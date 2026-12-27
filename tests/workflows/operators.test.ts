import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import { Fake } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { app } from "../../apps/backend/src/app";
import { Executor } from "../../apps/backend/src/execution";

async function setup() {
  const t = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), "secret");
  const api = app(async () => {}, { p, ops: "operator", hook: "hook" });
  const call = (path: string, body?: object, auth = "operator") =>
    api.request("/api/workflows/" + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + auth },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { t, p, f, call };
}
test("operator review is scoped, audited, and only rechecks a dispatched write", async () => {
  const { t, p, f, call } = await setup();
  const other = await setup();
  await p.syncOpenNdrs();
  await p.work();
  await p.work();
  const shipment = (
    await db.query('select id from "Shipment" where tenant=$1', [t])
  ).rows[0].id;
  const executor = new Executor(p, "secret", async () => true);
  const id = await executor.createAuthorizedAction({
    tenant: t,
    shipment,
    operation: "sample",
    authorization: "confirmed",
    revision: 1,
    input: {
      kind: "reattempt",
      body: { date: "2026-12-25", slot: "morning", note: "CANARY" },
    },
  });
  const path = "actions/" + id + "/recover";
  f.stale = true;
  f.faults = [200, "drop"];
  for (let i = 0; i < 3; i++) {
    await db.query('update "Job" set available=now() where tenant=$1', [t]);
    await p.work((j) => executor.executeAction(j));
  }
  expect((await call("unresolved", undefined, "invalid")).status).toBe(401);
  const view = await (await call("unresolved")).json();
  expect(view.items[0].status).toBe("NEEDS_REVIEW");
  expect(JSON.stringify(view)).not.toMatch(/CANARY|payload|A0/);
  expect((await (await call("metrics")).json()).worker_present).toBe(false);
  const request = { mode: "recheck", reason: "DELAYED_VISIBILITY" };
  expect((await other.call(path, request)).status).toBe(409);
  expect(
    (
      await call(path, {
        mode: "not-applied",
        reason: "PROVIDER_CONFIRMED_ABSENT",
      })
    ).status,
  ).toBe(400);
  expect(
    (await call(path, { mode: "retry", reason: "DEPENDENCY_RESTORED" })).status,
  ).toBe(409);
  expect((await call(path, request)).status).toBe(200);
  f.stale = false;
  await p.work((j) => executor.executeAction(j));
  expect(f.calls.filter((x) => x.key).length).toBe(1);
  expect((await (await call("unresolved")).json()).items).toHaveLength(0);
  const history = (
    await (await call("shipments/" + shipment + "/timeline")).json()
  ).items.map((e: { kind: string }) => e.kind);
  expect(history).toContain("DELAYED_VISIBILITY");
  expect(history).toContain("VERIFIED");
});
test("expired worker cannot overwrite the second worker's verified checkpoint", async () => {
  const { t, p, f, call } = await setup();
  await p.syncOpenNdrs();
  await p.work();
  await p.work();
  const shipment = (
    await db.query('select id from "Shipment" where tenant=$1', [t])
  ).rows[0].id;
  const e = new Executor(p, "secret", async () => true);
  await e.createAuthorizedAction({
    tenant: t,
    shipment,
    operation: "example",
    authorization: "approved",
    revision: 1,
    input: { kind: "opt-out", body: {} },
  });
  const ready = Promise.withResolvers<void>(),
    hold = Promise.withResolvers<void>();
  const original = p.client.forJob.bind(p.client);
  let first = true;
  p.client.forJob = (signal) => {
    const client = original(signal);
    const write = client.write.bind(client);
    client.write = async (...args) => {
      const r = await write(...args);
      if (first) {
        first = false;
        ready.resolve();
        await hold.promise;
      }
      return r;
    };
    return client;
  };
  const a = p.work((j) => e.executeAction(j));
  await ready.promise;
  try {
    await db.query(
      `update "Job" set expires=now() where tenant=$1 and status='RUNNING'`,
      [t],
    );
    await p.work((j) => e.executeAction(j));
  } finally {
    hold.resolve();
  }
  await a;
  const m = await (await call("metrics")).json();
  expect(m.stale_completions).toBe(1);
  expect(Number(m.verified_actions)).toBe(1);
  expect(f.timeline).toHaveLength(1);
});
