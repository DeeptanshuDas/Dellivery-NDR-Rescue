// Check the built Node function independently of Bun. Only use disposable loopback data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
assert.equal((await second.request("/health/ready")).status, 200);
console.log(
  "Two cold Node instances passed PostgreSQL readiness, portal access and evaluator routing checks.",
);
