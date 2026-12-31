import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// A reassigned public alias must never receive our bearer simply because it
// serves the same status page. Bind each fresh challenge to the configured origin.
export function demoProof(token: string, origin: string, nonce: string) {
  return createHmac("sha256", token)
    .update(JSON.stringify(["DeliveryRescue/demo-origin/v1", origin, nonce]))
    .digest("hex");
}

export const demoOrigin = "https://dellivery-ndr-rescue-v5ms.vercel.app";
export async function verifyDemoOrigin(
  origin: string,
  token: string | undefined,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  if (origin !== demoOrigin) throw Error("ORIGIN_UNVERIFIED");
  if (!token || !/^[\w-]{32,128}$/.test(token)) throw Error("OPS_TOKEN");
  const nonce = randomBytes(32).toString("hex");
  const r = await request(origin + "/api/demo/origin?nonce=" + nonce, {
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok || !r.headers.get("content-type")?.includes("application/json"))
    throw Error("ORIGIN_UNVERIFIED");
  const data = await r.json();
  if (
    typeof data?.proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.proof) ||
    !timingSafeEqual(
      Buffer.from(data.proof, "hex"),
      Buffer.from(demoProof(token, origin, nonce), "hex"),
    )
  )
    throw Error("ORIGIN_UNVERIFIED");
}
