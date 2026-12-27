import { test, expect } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Executor, type Operation } from "../../apps/backend/src/execution";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { claimJob } from "../../packages/database/src";
async function setup() {
  const t = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), "master");
  await p.syncOpenNdrs();
  await p.work();
  await p.work();
  const shipment = (
    await db.query('select id from "Shipment" where tenant=$1', [t])
  ).rows[0].id;
  const op: Operation = {
    tenant: t,
    shipment,
    operation: "test",
    revision: 1,
    authorization: "approved",
    input: {
      kind: "reattempt",
      body: { date: "2026-12-25", slot: "morning", note: "CANARY" },
    },
  };
  const executor = (after?: () => void) =>
    new Executor(
      p,
      "master",
      async (x) =>
        x.authorization === "approved" || x.authorization === "approved2",
      after,
    );
  const e = executor();
  async function work() {
    await db.query(
      `update "Job" set available=now(),expires=now() where tenant=$1 and status in ('RUNNING','RETRY_WAIT')`,
      [t],
    );
    await p.work((j) => e.executeAction(j));
  }
  const row = async (rev = 1) =>
    (
      await db.query(
        'select * from "ActionExecution" where tenant=$1 and revision=$2',
        [t, rev],
      )
    ).rows[0];
  return { e, f, t, p, op, executor, work, row };
}
test("lost response reconciles once, conflicts and authorization", async () => {
  const { e, f, op, row, work } = await setup();
  await expect(
    e.createAuthorizedAction({ ...op, authorization: "invalid" }),
  ).rejects.toThrow("UNAUTHORIZED");
  const ids = await Promise.all([
    e.createAuthorizedAction(op),
    e.createAuthorizedAction(op),
  ]);
  expect(ids[0]).toBe(ids[1]);
  await expect(
    e.createAuthorizedAction({ ...op, input: { kind: "opt-out", body: {} } }),
  ).rejects.toThrow("CONFLICT");
  await expect(
    e.createAuthorizedAction({
      ...op,
      revision: 2,
      authorization: "approved2",
    }),
  ).rejects.toThrow("BLOCKED");
  f.faults = [200, "drop"];
  await work();
  const r = await row();
  expect(r.status).toBe("VERIFIED");
  expect(r.payload).not.toContain("CANARY");
  expect(f.timeline).toHaveLength(1);
  expect(f.calls.filter((x) => x.key).map((x) => x.key)).toEqual([r.key]);
});
test("crash between provider commit and local acknowledgement", async () => {
  const { e, f, t, op, row, work, executor } = await setup();
  await e.createAuthorizedAction(op);
  const j = (await claimJob(db, t, 30000))!;
  await expect(
    executor(() => {
      throw Error("crash");
    }).executeAction(j),
  ).rejects.toThrow("crash");
  expect((await row()).status).toBe("IN_FLIGHT");
  await work();
  expect((await row()).status).toBe("VERIFIED");
  expect(f.calls.filter((x) => x.key)).toHaveLength(1);
});
test("stale evidence and ambiguous malformed success block supersession", async () => {
  const { e, f, op, row, work } = await setup();
  f.timeline.push({
    id: "old",
    applied: true,
    action: "reattempt",
    idempotency_key: "other",
  });
  await e.createAuthorizedAction(op);
  f.faults = [200, "malformed"];
  f.stale = true;
  await work();
  expect((await row()).status).toBe("UNKNOWN");
  await work();
  await work();
  expect((await row()).status).toBe("NEEDS_REVIEW");
  await expect(
    e.createAuthorizedAction({
      ...op,
      revision: 2,
      authorization: "approved2",
    }),
  ).rejects.toThrow("BLOCKED");
  expect(f.calls.filter((x) => x.key)).toHaveLength(1);
});
const address: Operation["input"] = {
  kind: "address",
  body: {
    line1: "Synthetic",
    landmark: "Example",
    city: "Test",
    pincode: "110001",
  },
};
test("verified address remains independent of rejected slot", async () => {
  const { e, f, op, row, work } = await setup();
  await e.createAuthorizedAction({ ...op, input: address });
  await work();
  expect((await row()).status).toBe("VERIFIED");
  await e.createAuthorizedAction({
    ...op,
    revision: 2,
    authorization: "approved2",
  });
  f.faults = [200, 422];
  await work();
  expect((await row(2)).status).toBe("FAILED_PERMANENT");
  expect(f.timeline.map((x) => x.action)).toEqual(["address"]);
});
test("serviceability outage and unsupported pin fail closed", async () => {
  const { e, f, op, row, work } = await setup();
  await e.createAuthorizedAction({ ...op, input: address });
  f.faults = [500, 500, 500];
  await work();
  expect((await row()).status).toBe("PENDING");
  f.faults = []; // Service recovers after the first durable deferral.
  f.serviceable = false;
  await work();
  expect((await row()).status).toBe("FAILED_PERMANENT");
  expect(f.timeline).toHaveLength(0);
});

test("authorized retry freezes key and bytes across 500", async () => {
  const { e, f, op, row, work } = await setup();
  await e.createAuthorizedAction(op);
  f.faults = [200, 500, 200];
  await work();
  const r = await row(),
    writes = f.calls.filter((x) => x.key);
  expect(r.status).toBe("VERIFIED");
  expect(writes.map((x) => x.key)).toEqual([r.key, r.key]);
  expect(writes[0].body).toBe(writes[1].body);
  expect(f.timeline).toHaveLength(1);
});
test("an already visible key is not new evidence", async () => {
  const { e, f, op, row, work } = await setup();
  await e.createAuthorizedAction(op);
  f.timeline.push({
    id: "old",
    action: "reattempt",
    applied: true,
    idempotency_key: (await row()).key,
  });
  await work();
  expect((await row()).status).toBe("NEEDS_REVIEW");
  expect(f.calls.filter((x) => x.key)).toHaveLength(0);
});
