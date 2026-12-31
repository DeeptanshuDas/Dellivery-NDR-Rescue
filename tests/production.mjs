// Check the built Node function independently of Bun. Only use disposable loopback data.
import assert from "node:assert/strict";
import { randomUUID, createHmac, randomBytes } from "node:crypto";
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.match(url.pathname, /^\/\w+_test$/);
Object.assign(process.env, {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "example.invalid",
  WORKER_ENABLED: "false",
  TENANT_ID: randomUUID(),
  MASTER_KEY: randomUUID(),
  OPS_TOKEN: randomUUID(),
  WEBHOOK_TOKEN: randomUUID(),
  AI_PROVIDER: "local",
  TMS_API_KEY: randomUUID(),
  ENABLE_EVAL_HOOKS: "true",
});
delete process.env.WEB_ORIGIN;
const load = async (i) =>
  (await import("../apps/backend/dist/index.js?cold=" + i)).default;
const app = await load(1);
for (const [path, status, method = "GET"] of [
  ["/health/live", 200],
  ["/health/ready", 200],
  ["/api/portal/status", 200],
  ["/api/ndr", 401],
  ["/api/portal/ops/events", 401],
  ["/api/eval/conversations", 400, "POST"],
  ["/api/eval/conversations/" + randomUUID() + "/messages", 400, "POST"],
]) {
  const r = await app.request(path, { method });
  assert.equal(r.status, status, path);
  assert.match(r.headers.get("content-type"), /application\/json/);
}
const second = await load(2);
const nonce = randomBytes(32).toString("hex");
const proofURL = "/api/demo/origin?nonce=" + nonce;
assert.equal((await second.request(proofURL)).status, 401);
assert.equal((await second.request("/health/ready")).status, 200);
const post = {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.OPS_TOKEN },
};
assert.equal((await second.request("/api/demo/operator", post)).status, 404);
process.env.WORKER_ENABLED = "true";
process.env.DEMO_CHAT_ENABLED = "true";
const demo = await load(3);
assert.equal((await demo.request("/api/demo/origin?nonce=bad")).status, 400);
const proof = await demo.request(proofURL);
assert.equal(proof.status, 200);
assert.equal(proof.headers.get("cache-control"), "no-store");
assert.deepEqual(await proof.json(), {
  proof: createHmac("sha256", process.env.OPS_TOKEN)
    .update(
      JSON.stringify([
        "DeliveryRescue/demo-origin/v1",
        "https://example.invalid",
        nonce,
      ]),
    )
    .digest("hex"),
});
for (const path of ["/api/demo/operator", "/api/demo/tick"]) {
  assert.equal((await demo.request(path, { method: "POST" })).status, 401);
}
assert.equal((await demo.request("/health/ready")).status, 503);
const tick = await demo.request("/api/demo/tick", post);
assert.equal((await demo.request("/api/demo/tick?chat=1", post)).status, 200);
assert.equal(
  (await demo.request("/api/demo/tick?chat=1", { method: "POST" })).status,
  401,
);
assert.equal(tick.status, 200);
assert.deepEqual(await tick.json(), { worked: false });
assert.equal((await demo.request("/health/ready")).status, 200);
assert.equal(
  (await (await demo.request("/api/portal/status")).json()).worker,
  "active",
);
const grant = await (await demo.request("/api/demo/operator", post)).json();
assert.match(grant.path, /^\/ops#invite=[a-f0-9]{64}$/);
for (const expected of [200, 401]) {
  const exchange = await demo.request("/api/portal/exchange", {
    method: "POST",
    headers: {
      Origin: "https://example.invalid",
      "X-Rescue": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      token: grant.path.split("=")[1],
      conversation: null,
    }),
  });
  assert.equal(exchange.status, expected);
}
console.log(
  "Authenticated demo worker heartbeat and single-use operator grant passed.",
);
console.log(
  "Two cold Node instances passed PostgreSQL readiness, portal access and evaluator routing checks.",
);
