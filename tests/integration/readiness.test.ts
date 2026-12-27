import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import { Fake } from "../fake";
import { app } from "../../apps/backend/src/app";
import { Channels } from "../../apps/backend/src/channels";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { invite, origin } from "../../apps/backend/src/portal/session";
import { windowLimit } from "../../packages/database/src";

test("demo invitations require an operator, a matching live event and a single case scope", async () => {
  const t = await tenant(),
    master = crypto.randomUUID(),
    fake = new Fake();
  const p = new Pipeline(db, t, fake.client(), master);
  const channels = new Channels(db, master, false, p);
  const serve = (demo: boolean) =>
    app(async () => {}, { demo, p, channels, ops: "private", hook: "secret" });
  const api = serve(true);
  await db.tx(async (c) => {
    await p.ingestNdrEvent(c, fake.items[0], "open");
  });
  const id = (
    await db.query('select id from "RescueCase" where tenant=$1', [t])
  ).rows[0].id;
  const path = "/api/portal/ops/cases/" + id + "/simulator";
  const post = (url: string, body: object, cookie = "", server = api) =>
    server.request(url, {
      method: "POST",
      headers: {
        Origin: origin(),
        "X-Rescue": "1",
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    });
  async function login(role: "viewer" | "operator") {
    const link = await invite(db, t, "Test", role);
    const r = await post("/api/portal/exchange", {
      token: new URL(link).hash.slice(8),
      conversation: null,
    });
    return r.headers.get("set-cookie")!.split(";")[0]!;
  }
  expect((await post(path, {})).status).toBe(401);
  expect((await post(path, {}, await login("viewer"))).status).toBe(403);
  const cookie = await login("operator");
  expect((await post(path, {}, cookie, serve(false))).status).toBe(404);
  expect(
    (await post(path.replace(id, crypto.randomUUID()), {}, cookie)).status,
  ).toBe(409);
  fake.items[0]!.ndr_id = "different";
  expect((await post(path, {}, cookie)).status).toBe(409);
  fake.items[0]!.ndr_id = "N0";
  const r = await post(path, {}, cookie);
  expect(r.status).toBe(200);
  const link = new URL(((await r.json()) as { path: string }).path, origin());
  const body = {
    token: link.hash.slice(8),
    conversation: link.pathname.split("/")[2],
  };
  expect((await post("/api/portal/exchange", body)).status).toBe(200);
  expect((await post("/api/portal/exchange", body)).status).toBe(401);
  expect((await post(path, {}, cookie)).status).toBe(200);
  expect(
    (await db.query('select id from "Conversation" where tenant=$1', [t]))
      .rowCount,
  ).toBe(1);
  expect(fake.effects.length).toBe(0);
});
test("independent API instances share a rolling reservation window", async () => {
  const name = "test:" + crypto.randomUUID();
  let now = 1000;
  const a = windowLimit(db, 2, () => now),
    b = windowLimit(db, 2, () => now);
  expect((await Promise.all([a(name), b(name), a(name)])).sort()).toEqual([
    0, 0, 60000,
  ]);
  now += 60001;
  expect(await b(name)).toBe(0);
});
