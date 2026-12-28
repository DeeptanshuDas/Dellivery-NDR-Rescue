// The Hono service packages dist/index.js. Import it under Node before accepting a build.
import assert from "node:assert/strict";
import handler from "./dist/index.js";

assert.equal(typeof handler.fetch, "function");
const response = await handler.fetch(
  new Request("https://example.invalid/health/live"),
);
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { live: true });
