import { expect, test } from "bun:test";
import {
  demoOrigin,
  demoProof,
  verifyDemoOrigin,
} from "../../apps/backend/src/demo-origin";

test("the presenter sends no credentials until the configured server proves its identity", async () => {
  const token = crypto.randomUUID();
  let prior = "";
  let requests = 0;
  async function server(url: string, init: RequestInit) {
    requests++;
    const u = new URL(url);
    expect(u.origin).toBe(demoOrigin);
    expect(u.pathname).toBe("/api/demo/origin");
    expect(url).not.toContain(token);
    expect(init.redirect).toBe("error");
    expect(init.credentials).toBe("omit");
    expect(init.headers).toBeUndefined();
    const nonce = u.searchParams.get("nonce")!;
    expect(nonce).toMatch(/^[a-f0-9]{64}$/);
    prior = demoProof(token, demoOrigin, nonce);
    return Response.json({ proof: prior });
  }
  await expect(
    verifyDemoOrigin("https://other.invalid", token, server),
  ).rejects.toThrow("ORIGIN_UNVERIFIED");
  expect(requests).toBe(0);
  await verifyDemoOrigin(demoOrigin, token, server);
  await expect(
    verifyDemoOrigin(demoOrigin, token, async () =>
      Response.json({ proof: prior }),
    ),
  ).rejects.toThrow("ORIGIN_UNVERIFIED");
  await expect(
    verifyDemoOrigin(demoOrigin, crypto.randomUUID(), server),
  ).rejects.toThrow("ORIGIN_UNVERIFIED");
  await expect(
    verifyDemoOrigin(
      demoOrigin,
      token,
      async () => new Response(null, { status: 404 }),
    ),
  ).rejects.toThrow("ORIGIN_UNVERIFIED");
});
