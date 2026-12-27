import { test, expect } from "bun:test";
import { provider } from "./provider";
test("provider log deduplicates and refuses same key with different body", async () => {
  const { server, effects, posts } = await provider("ok", "test");
  try {
    const post = (body: string) =>
      fetch(new URL("/v1/shipments/A0/reattempt", server.url), {
        method: "POST",
        headers: { Authorization: "Bearer test", "Idempotency-Key": "stable" },
        body,
      });
    expect((await post("{}")).status).toBe(200);
    expect((await post("{}")).status).toBe(200);
    expect((await post('{"x":1}')).status).toBe(409);
    expect(await posts()).toHaveLength(3);
    expect(await effects()).toHaveLength(1);
  } finally {
    await server.stop(true);
  }
});
