import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import { claimJob, enqueue, completeJob } from "../../packages/database/src";
test("rollback, concurrent dedupe and fencing", async () => {
  const t = await tenant();
  await expect(
    db.tx(async (c) => {
      await enqueue(c, t, "test", "1");
      throw Error("abort");
    }),
  ).rejects.toThrow("abort");
  expect(await claimJob(db, t, 5000)).toBeUndefined();
  await Promise.all(
    Array.from({ length: 8 }, () => db.tx((c) => enqueue(c, t, "test", "1"))),
  );
  const j = (await claimJob(db, t, 5000))!;
  expect(await claimJob(db, t, 5000)).toBeUndefined();
  await db.query('update "Job" set expires=now() where tenant=$1', [t]);
  const next = (await claimJob(db, t, 5000))!;
  await expect(db.tx((c) => completeJob(c, j))).rejects.toThrow("LEASE_LOST");
  await db.tx((c) => completeJob(c, next));
});
