import { test, expect } from "bun:test";
import { spawn } from "bun";
import "../db";
test("real server boots with worker disabled and checks PostgreSQL", async () => {
  const port = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const url = port.url,
    number = port.port!;
  await port.stop(true);

  const child = spawn([process.execPath, "apps/backend/src/index.ts"], {
    env: {
      ...process.env,
      PORT: String(number),
      TMS_API_KEY: "test",
      TMS_BASE_URL: "https://d2fx6o52qv8n2b.cloudfront.net",
      OPS_TOKEN: crypto.randomUUID(),
      WEBHOOK_TOKEN: crypto.randomUUID(),
      MASTER_KEY: crypto.randomUUID(),
      TENANT_ID: crypto.randomUUID(),
      WORKER_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    for (let i = 0; i < 50; i++) {
      const r = await fetch(new URL("/health/ready", url)).catch(() => null);
      if (r) {
        expect(r.status).toBe(200);
        return;
      }
      await Bun.sleep(100);
    }
    throw Error("startup failed");
  } finally {
    child.kill();
    await child.exited;
  }
}, 10000);
