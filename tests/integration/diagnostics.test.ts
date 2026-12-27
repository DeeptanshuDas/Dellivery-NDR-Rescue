import { expect, test } from "bun:test";
import { db, tenant } from "../db";
import { Fake } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Channels } from "../../apps/backend/src/channels";
import { app } from "../../apps/backend/src/app";
import { readiness, trace } from "../../apps/backend/src/diagnostics";
import { metrics } from "../../apps/backend/src/metrics";

test("stale worker fails readiness independently of liveness and carrier", async () => {
  const t = await tenant();
  await db.query(
    `update "Tenant" set credential='env:TMS_API_KEY',heartbeat=now()-interval '121 seconds' where id=$1`,
    [t],
  );
  const api = app(() => readiness(db, t, true));
  expect((await api.request("/health/live")).status).toBe(200);
  expect((await api.request("/health/ready")).status).toBe(503);
  await db.query('update "Tenant" set heartbeat=now() where id=$1', [t]);
  expect((await api.request("/health/ready")).status).toBe(200);
});
test("lost response traces one effect without identifiers, secrets or private input", async () => {
  const f = new Fake(),
    t = await tenant(),
    master = crypto.randomUUID(),
    logs: object[] = [];
  f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
  const p = new Pipeline(db, t, f.client(), master, 60000, 50, (x) =>
    logs.push(x),
  );
  const { web } = new Channels(db, master, false, p);
  const id = (await web.start("A0", "web")).conversation_id;
  await web.send(id, "tomorrow morning");
  f.faults = [200, "drop"];
  await web.send(id, "yes");
  const shipment = (
    await db.query('select id from "Shipment" where tenant=$1', [t])
  ).rows[0].id;
  const spans = await trace(db, t, shipment);
  expect(new Set(spans.map((x) => x.traceId)).size).toBe(1);
  expect(new Set(spans.map((x) => x.spanId)).size).toBe(spans.length);
  expect(spans.map((x) => x.name).join(" ")).toMatch(
    /NORMALIZED.*CONTACTED.*EXTRACT_LOCAL.*PLAN.*CONFIRMED.*JOB_CLAIM.*DISPATCH.*TIMEOUT_OR_LOST_RESPONSE.*RECONCILE.*VERIFIED/,
  );
  expect(await trace(db, await tenant(), shipment)).toEqual([]);
  const stats = await metrics(db, t);
  expect(Number(stats.lost_responses)).toBe(1);
  expect(Number(stats.verified_actions)).toBe(1);
  expect(f.effects).toHaveLength(1);
  expect(JSON.stringify([stats, spans, logs, f.logs])).not.toMatch(
    /CANARY|tomorrow|morning|Bearer|\bA0\b/,
  );
});
test("HTTP hooks use the supplied credentials and preserve languages during concurrent retries", async () => {
  const t = await tenant(),
    master = crypto.randomUUID(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), master);
  const channels = new Channels(
    db,
    master,
    true,
    p,
    {},
    { now: () => f.time, fetch: f.fetch },
  );
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: app(async () => {}, { p, channels, ops: "test", hook: "test" })
      .fetch,
  });
  try {
    const post = async (path: string, data: object, key?: string) => {
      const res = await fetch(
        new URL("/api/eval/conversations" + path, server.url),
        {
          method: "POST",
          headers: key ? { "Idempotency-Key": key } : {},
          body: JSON.stringify(data),
        },
      );
      expect(res.status).toBe(200);
      return res.json();
    };
    for (const [l, text, yes, script] of [
      ["en", "tomorrow morning", "yes", /morning/i],
      ["hi", "कल सुबह", "हाँ", /\p{Script=Devanagari}/u],
      ["ta", "நாளை காலை", "ஆம்", /\p{Script=Tamil}/u],
      ["hinglish", "kal subah", "haan", /subah|morning/i],
    ] as const) {
      f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
      f.items[0].customer = { preferred_language: l };
      f.timeline = [];
      f.effects = [];
      const start = await post("", { awb: "A0", tms_api_key: "fixture_" + l });
      const path = "/" + start.conversation_id + "/messages";
      const answer = await post(path, { text });
      expect(answer.messages[0].text).toMatch(script);
      const request = () => post(path, { text: yes }, "sameSource");
      const [a, b] = await Promise.all([request(), request()]);
      expect(a).toEqual(b);
      expect(a.messages).toHaveLength(1);
      expect(f.effects).toHaveLength(1);
      expect(JSON.parse(f.effects[0].body)).toMatchObject({
        date: "2026-12-25",
        slot: "morning",
      });
    }
  } finally {
    await server.stop(true);
  }
});
