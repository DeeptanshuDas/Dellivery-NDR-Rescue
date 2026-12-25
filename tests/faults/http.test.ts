import { test, expect } from "bun:test";
import { Fake } from "../fake";
import { Client } from "../../packages/tms-client/src";
test("loopback fake server checks JSON bounds, timeout, redirect and recovery", async () => {
  const fake = new Fake();
  let mode = "timeout";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      if (mode === "timeout") await Bun.sleep(150);
      if (mode === "redirect")
        return Response.redirect(new URL("/forbidden", req.url));
      if (mode === "size")
        return Response.json({ padding: "x".repeat(1050000) });
      return fake.fetch(new URL(req.url), { headers: req.headers });
    },
  });
  try {
    const client = new Client({
      permit: async () => 0,
      master: "secret",
      secret: () => "CANARY",
      max: 1,
      timeout: 80,
      fetch: (url, init) => fetch(new URL(url.pathname, server.url), init),
    });
    await expect(client.getShipment("A0")).rejects.toMatchObject({
      category: "timeout",
    });
    mode = "redirect";
    await expect(client.getShipment("A0")).rejects.toThrow();
    mode = "size";
    await expect(client.getShipment("A0")).rejects.toMatchObject({
      category: "protocol",
    });
    mode = "ok";
    expect((await client.getShipment("A0")).awb).toBe("A0");
  } finally {
    await server.stop(true);
  }
});
