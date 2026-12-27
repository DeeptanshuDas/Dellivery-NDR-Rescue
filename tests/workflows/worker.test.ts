import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import {
  Database,
  claimDueJobs,
  enqueue,
  completeJob,
  recoverExpiredJobs,
  renew,
  guard,
  scheduleRetry,
} from "../../packages/database/src";
test("two pools race, renew and recover then stale domain commit rolls back", async () => {
  const t = await tenant(),
    other = new Database({ connectionString: process.env.DATABASE_URL });
  try {
    await db.tx((c) => enqueue(c, t, "test", "one"));
    const race = await Promise.all(
      [db, other].map((pool) => claimDueJobs(pool, t, 5000, 1)),
    );
    expect(race.flat()).toHaveLength(1);
    const j = race.flat()[0];
    expect(await renew(db, j, 5000)).toBe(true);
    expect(await recoverExpiredJobs(other, t)).toBe(0);
    await db.query('update "Job" set expires=now() where tenant=$1', [t]);
    expect(await claimDueJobs(other, t, 5000, 1)).toHaveLength(0);
    expect(await recoverExpiredJobs(other, t)).toBe(1);
    const [b] = await claimDueJobs(other, t, 5000, 1);
    expect(b.generation).toBe(j.generation + 1);
    expect(await renew(db, j, 1000)).toBe(false);
    await expect(
      db.tx(async (c) => {
        await enqueue(c, t, "test", "stale");
        await completeJob(c, j);
      }),
    ).rejects.toThrow("LEASE_LOST");
    await other.tx(async (c) => {
      await guard(c, b);
      await scheduleRetry(c, b, "throttle", 0, false);
    });
    const [next] = await claimDueJobs(db, t, 5000, 1);
    expect(next.failures).toBe(0);
    await db.tx((c) => completeJob(c, next));
    expect(
      (await db.query('select * from "Job" where tenant=$1', [t])).rowCount,
    ).toBe(1);
  } finally {
    await other.end();
  }
});
test("locked rows are skipped and capacity is respected", async () => {
  const t = await tenant();
  await db.tx(async (c) => {
    for (const ref of ["1", "2", "3"]) await enqueue(c, t, "test", ref);
  });
  await db.tx(async (c) => {
    await c.query(
      'select id from "Job" where tenant=$1 and ref=$2 for update',
      [t, "1"],
    );
    const jobs = await claimDueJobs(db, t, 5000, 1);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].ref).not.toBe("1");
  });
  expect(await claimDueJobs(db, t, 5000, 4)).toHaveLength(2);
});
