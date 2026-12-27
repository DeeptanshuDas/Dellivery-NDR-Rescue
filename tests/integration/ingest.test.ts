import { expect, test } from "bun:test";
import { db, tenant } from "../db";
import { Fake, events } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { app } from "../../apps/backend/src/app";
export async function setup() {
  const t = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), "secret");
  const logs: object[] = [];
  const api = app(async () => db.query("select 1"), {
    p,
    ops: "OPS",
    hook: "HOOK",
    log: (x) => logs.push(x),
  });
  const get = (path: string) =>
    api.request("/api/" + path, { headers: { Authorization: "Bearer OPS" } });
  return { t, f, p, api, get, logs };
}
test("auth, concurrent webhook, poll race, readiness, isolation, closure", async () => {
  const { p, f, t, api, get, logs } = await setup();
  const post = (key: string, body: object) =>
    api.request("/api/webhooks/tms/" + key, {
      method: "POST",
      body: JSON.stringify(body),
    });
  expect((await api.request("/api/ndr")).status).toBe(401);
  expect((await get("ndr?limit=0")).status).toBe(400);
  expect((await post("BAD", {})).status).toBe(401);
  expect((await post("HOOK", {})).status).toBe(400);
  const hook = { type: "ndr.created", data: f.items[0] };
  const results = await Promise.all(
    Array.from({ length: 8 }, () => post("HOOK", hook)),
  );
  expect(results.every((x) => x.status === 202)).toBe(true);
  expect((await (await get("ndr")).json()).items).toHaveLength(0);
  f.items.push({ ...f.items[0], ndr_id: "N1" });
  const ids = await Promise.all([p.syncOpenNdrs(), p.syncOpenNdrs()]);
  expect(ids[0]).toBe(ids[1]);
  await Promise.all([p.work(), p.work()]);
  while (await p.work()) {}
  const rows = (await (await get("ndr")).json()).items;
  expect(rows).toHaveLength(2);
  expect(rows[0].state).toBe("READY_FOR_CONVERSATION");
  expect(
    (await (await get("shipments/A0/timeline")).json()).items,
  ).toHaveLength(6);
  expect(JSON.stringify(logs)).not.toMatch(/HOOK|OPS|A0/);
  const other = await setup();
  await other.p.syncOpenNdrs();
  await other.p.work();
  expect((await other.get("ndr/" + rows[0].id)).status).toBe(404);
  expect(
    (await db.query('select id from "Job" where tenant=$1', [t])).rowCount,
  ).toBe(4);
  f.closed = f.items;
  await p.reconcileClosedNdrs();
  await p.work();
  await p.syncOpenNdrs();
  await p.work();
  expect((await (await get("ndr")).json()).items[0].state).toBe("CLOSED");
});
test("40 pages durably persist 2000 cases", async () => {
  const { p, f, t } = await setup();
  f.items = events(2000);
  await p.syncOpenNdrs();
  await p.work();
  // The provider allows 30 pages per minute. The worker releases the lease during cooldown.
  const deferred = (
    await db.query(
      `select failures, status, expires,available>now()+interval '50 seconds' as delayed from "Job" where tenant=$1 and kind='open'`,
      [t],
    )
  ).rows[0];
  expect(deferred).toEqual({
    failures: 0,
    status: "RETRY_WAIT",
    expires: null,
    delayed: true,
  });
  f.time += 60000;
  await db.query(
    `update "Job" set available=now() where tenant=$1 and kind='open'`,
    [t],
  );
  await p.work();
  expect(f.calls.filter((c) => c.path.endsWith("/ndr"))).toHaveLength(41);
  expect(
    (
      await db.query(
        'select pages,total,status from "SyncRun" where tenant=$1',
        [t],
      )
    ).rows[0],
  ).toEqual({ pages: 40, total: 2000, status: "SUCCEEDED" });
  expect(
    (
      await db.query(
        'select count(distinct event)::int as n from "RescueCase" where tenant=$1',
        [t],
      )
    ).rows[0].n,
  ).toBe(2000);
}, 120000);
test("rollback and terminal snapshots", async () => {
  const { p, f, t, get } = await setup();
  await expect(
    db.tx(async (c) => {
      await p.ingestNdrEvent(c, f.items[0], "open");
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(
    (await db.query('select id from "Job" where tenant=$1', [t])).rowCount,
  ).toBe(0);
  f.status = "delivered";
  await p.syncOpenNdrs();
  await p.work();
  await p.work();
  expect((await (await get("ndr")).json()).items[0].state).toBe("CLOSED");
});
