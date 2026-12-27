import { ownership } from "../orchestration/operations";
import { type Hono, type Context } from "hono";
import { token } from "contracts";
import { z } from "zod";
import type { Channels } from "../channels";
import { TmsError } from "tms-client";
const start = z.strictObject({
  awb: token,
  tms_api_key: z.string().regex(/^[\x21-\x7e]{8,256}$/),
});
const incoming = z.strictObject({ text: z.string().trim().min(1).max(4000) });
const fail = (c: Context, status: 400 | 401 | 404 | 409 | 429 | 503) =>
  c.json({ error: "REQUEST_" + status }, status);
async function safe(c: Context, work: () => Promise<unknown>) {
  try {
    return c.json((await work()) as object);
  } catch (e) {
    if (e instanceof TmsError && e.category === "auth") return fail(c, 401);
    if (e instanceof Error && e.message === "MISSING") return fail(c, 404);
    if (e instanceof Error && ["INELIGIBLE", "AMBIGUOUS"].includes(e.message))
      return fail(c, 409);
    return fail(c, 503);
  }
}
export function evalRoutes(api: Hono, channels?: Channels) {
  let requests: number[] = [];
  const bySession = new Map<string, number[]>();
  api.use("/api/eval/*", async (c, next) => {
    if (!channels?.enabled) return fail(c, 404);
    requests = requests.filter((t) => t > Date.now() - 60000);
    if (requests.length >= 600) return fail(c, 429);
    requests.push(Date.now());
    const id = c.req.path.split("/")[4];
    if (id && z.uuid().safeParse(id).success) {
      const now = Date.now();
      for (const [key, times] of bySession)
        if (times.at(-1)! <= now - 60000) bySession.delete(key);
      const hits = (bySession.get(id) ?? []).filter((t) => t > now - 60000);
      if (hits.length >= 60) return fail(c, 429);
      bySession.set(id, [...hits, now]);
    }
    await next();
  });
  if (!channels?.enabled) return;
  api.post("/api/eval/conversations", async (c) => {
    const r = start.safeParse(await c.req.json().catch(() => null));
    if (!r.success) return fail(c, 400);
    return safe(c, () => channels.start(r.data.awb, r.data.tms_api_key));
  });
  messages(api, channels, "eval");
}
function messages(api: Hono, channels: Channels, channel: "web" | "eval") {
  const path =
    (channel === "eval" ? "/api/eval" : "/api") + "/conversations/:id/messages";
  api.post(path, async (c) => {
    const r = incoming.safeParse(await c.req.json().catch(() => null)),
      id = c.req.param("id") ?? "";
    const source = token.optional().safeParse(c.req.header("Idempotency-Key"));
    if (!source.success || !r.success || !z.uuid().safeParse(id).success)
      return fail(c, 400);
    return safe(c, async () =>
      (await channels.resolve(id, channel)).send(id, r.data.text, source.data),
    );
  });
}
export function webRoutes(api: Hono, channels: Channels) {
  messages(api, channels, "web");
  for (const mode of ["claim", "resume"] as const)
    api.post("/api/conversations/:id/" + mode, async (c) =>
      safe(c, async () => {
        const id = c.req.param("id") ?? "";
        return ownership(await channels.resolve(id, "web"), id, mode);
      }),
    );
  api.post("/api/conversations", async (c) => {
    const r = z
      .strictObject({ awb: token })
      .safeParse(await c.req.json().catch(() => null));
    if (!r.success) return fail(c, 400);
    return safe(c, () => channels.web.start(r.data.awb, "web"));
  });
  api.get("/api/conversations/:id/messages", async (c) =>
    safe(c, async () => {
      const id = c.req.param("id"),
        service = await channels.resolve(id, "web");
      const cursor = z.coerce
        .number()
        .int()
        .nonnegative()
        .default(0)
        .parse(c.req.query("after"));
      return {
        messages: (
          await service.p.db.query(
            'select id,direction,sequence,redacted,created from "Message" where tenant=$1 and conversation=$2 and sequence>$3 order by sequence limit 500',
            [service.p.tenant, id, cursor],
          )
        ).rows,
      };
    }),
  );
}
