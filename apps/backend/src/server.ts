import { Hono } from "hono";
import { createRuntime } from "./runtime";

// One pool per function instance. Concurrent cold requests share initialization.
const server = new Hono();
let runtime: ReturnType<typeof createRuntime> | undefined;
let tenantReady: Promise<void> | undefined;

// Log an allowlisted cause privately. Never serialize a driver error, URL or credential.
server.onError((error, c) => {
  const codes = new Set([
    "ECONNREFUSED",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "ECONNRESET",
    "28P01",
    "28000",
    "3D000",
    "42P01",
    "42703",
    "42501",
    "53300",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  ]);
  const code = "code" in error ? String(error.code) : "";
  let database = "invalid";
  try {
    const { hostname } = new URL(process.env.DATABASE_URL ?? "");
    database = /^(localhost|127\..+|\[::1\]|0\.0\.0\.0)$/i.test(hostname)
      ? "loopback"
      : "remote";
  } catch {
    /* missing or invalid URL */
  }
  const fields = error.message.startsWith("Invalid environment configuration: ")
    ? error.message
        .split(": ")[1]
        ?.split(", ")
        .filter((name) => /^[A-Z_]+$/.test(name))
    : undefined;
  console.error(
    JSON.stringify({
      event: "backend_startup_failed",
      database,
      fields,
      reason: fields
        ? "configuration"
        : codes.has(code)
          ? code
          : error.message === "CONFIG"
            ? "tenant_binding"
            : "initialization",
    }),
  );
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
