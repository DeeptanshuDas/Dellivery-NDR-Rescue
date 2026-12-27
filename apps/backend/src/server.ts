import { Hono } from "hono";
import { createRuntime } from "./runtime";

// One pool per function instance. Concurrent cold requests share initialization.
const server = new Hono();
let runtime: ReturnType<typeof createRuntime> | undefined;
let tenantReady: Promise<void> | undefined;

server.onError((_, c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ error: "UNAVAILABLE" }, 503);
});

server.all("*", async (c) => {
  if (c.req.method === "GET" && c.req.path === "/health/live") {
    c.header("Cache-Control", "no-store");
    return c.json({ live: true });
  }
  runtime ??= createRuntime();
  if (c.req.path !== "/health/live") {
    tenantReady ??= runtime.initializeTenant().catch((error) => {
      tenantReady = undefined;
      throw error;
    });
    await tenantReady;
  }
  return runtime.api.fetch(c.req.raw);
});

export default server;
