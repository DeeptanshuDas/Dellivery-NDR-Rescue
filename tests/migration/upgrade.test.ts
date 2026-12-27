import { expect, test } from "bun:test";
import { db, tenant } from "../db";
test("Phase 2 data survives upgrade and abandoned writes go to review", async () => {
  expect(
    (
      await db.query(
        "select count(*)::int n from pg_tables where schemaname='public'",
      )
    ).rows[0].n,
  ).toBe(0);
  const setup = Bun.spawn(
    [
      process.execPath,
      "run",
      "--cwd",
      "packages/database",
      "prisma",
      "db",
      "migrate",
      "--to",
      "0d19162f",
      "--yes",
      "--no-advance-ref",
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  expect(await setup.exited).toBe(0);
  const t = await tenant();
  await db.tx(async (c) => {
    await c.query(
      `insert into "Shipment"(id,tenant,awb) values(gen_random_uuid(),$1,'A0')`,
      [t],
    );
    await c.query(
      `insert into "NDREvent"(id,tenant,shipment,source,reason,category,status,occurred) select gen_random_uuid(),tenant,id,'sample','test','UNKNOWN','open',now() from "Shipment" where tenant=$1`,
      [t],
    );
    await c.query(
      `insert into "RescueCase"(id,tenant,event,shipment,status) select gen_random_uuid(),tenant,id,shipment,'QUEUED' from "NDREvent" where tenant=$1`,
      [t],
    );
    await c.query(
      `insert into "Job"(id,tenant,kind,dedupe,ref) select gen_random_uuid(),tenant,'enrich','enrich'||id,id from "NDREvent" where tenant=$1`,
      [t],
    );
  });
  await db.query(
    `insert into "ActionExecution"(id,tenant,shipment,operation,revision,kind,"authorization",key,digest,payload,status)
select gen_random_uuid(),tenant,id,'legacy',1,'reattempt','old','unchanged','','','IN_FLIGHT' from "Shipment" where tenant=$1`,
    [t],
  );
  const run = Bun.spawn([process.execPath, "run", "db:deploy"], {
    stdout: "inherit",
    stderr: "inherit",
  });
  expect(await run.exited).toBe(0);
  expect(
    (
      await db.query(
        `select r.status,j.maximum,a.status as outcome,a.key from "RescueCase" r join "Job" j using(tenant) join "ActionExecution" a using(tenant) where tenant=$1`,
        [t],
      )
    ).rows,
  ).toEqual([
    { status: "QUEUED", maximum: 5, outcome: "NEEDS_REVIEW", key: "unchanged" },
  ]);
}, 120000);
