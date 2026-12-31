import { runtime } from "./diagnostics";
import { demoProof } from "./demo-origin";
import { portal } from "./portal/routes";
import { invite, origin } from "./portal/session";
import { operatorRoutes } from "./routes/workflows";
import { evalRoutes, webRoutes } from "./routes/conversations";
import type { Channels } from "./channels";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { token, signal } from "contracts";
import type { Pipeline } from "./ingestion/ingestion";
const match = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const pagination = z.strictObject({
  page: z.coerce.number().int().positive().max(10000).default(1),
  limit: z.coerce.number().int().positive().max(100).default(50),
});
const filters = pagination.extend({
  status: z.enum(["open", "closed"]).optional(),
  reason: token.optional(),
});
export function app(
  check: () => Promise<unknown>,
  service?: {
    p: Pipeline;
    demo?: boolean;
    simulatedCarrier?: boolean;
    worker?: boolean;
    tick?: (chatOnly: boolean) => Promise<boolean>;
    provider?: "local" | "openai" | "openrouter";
    requests?: import("./metrics").Requests;
    channels?: Channels;
    ops: string;
    hook: string;
    log?: (x: object) => void;
  },
) {
  const api = new Hono();
  const ids = new WeakMap<Context, string>();
  function fail(c: Context, status: 400 | 401 | 404 | 413 | 429 | 503) {
    return c.json(
      { error: "REQUEST_" + status, requestId: ids.get(c) },
      status,
    );
  }
  api.use("*", async (c, next) => {
    const id = crypto.randomUUID();
    const started = Date.now();
    ids.set(c, id);
    c.header("X-Request-ID", id);
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'",
    );
    await next();
    if (c.res.status === 401) runtime.auth_failures++;
    if (c.req.path.startsWith("/api/portal/")) {
      if (c.res.status >= 500) runtime.portal_5xx++;
      else if (c.res.status >= 400) runtime.portal_4xx++;
    }
    service?.log?.({
      requestId: id,
      status: c.res.status,
      elapsed: Date.now() - started,
    });
  });
  api.onError((_, c) => fail(c, 503));
  api.notFound((c) => fail(c, 404));
  api.get("/health/live", (c) => c.json({ live: true }));
  api.get("/health/ready", async (c) => {
    await check();
    return c.json({ ready: true });
  });
  if (!service) return api;
  const { p, ops, hook } = service,
    { db, tenant: t } = p;
  api.use(
    "/api/*",
    bodyLimit({ maxSize: 16384, onError: (c) => fail(c, 413) }),
  );
  evalRoutes(api, service.channels);
  api.get("/api/portal/status", async (c) => {
    const row = (
      await db.query(
        `select blocked is not null blocked,heartbeat>now()-interval '120 seconds' fresh,
    (select max(total) from "SyncRun" where tenant=$1 and filter='open' and finished is null) pending,
    (select max(finished) from "SyncRun" where tenant=$1 and filter='open' and status='SUCCEEDED') synced
    from "Tenant" where id=$1`,
        [t],
      )
    ).rows[0];
    if (!row) return fail(c, 503);
    return c.json({
      database: "connected",
      worker: !service.worker ? "manual" : row.fresh ? "active" : "stale",
      carrier: row.blocked
        ? "blocked"
        : service.simulatedCarrier
          ? "simulated"
          : row.pending != null && row.pending > 0
            ? "partial sync (" + row.pending + " records read)"
            : row.synced
              ? "last sync succeeded"
              : "unverified",
      lastSync: row.synced,
      provider: service.provider ?? "local",
    });
  });
  if (service.channels) portal(api, service.channels, service.demo);
  if (service.demo) {
    api.get("/api/demo/origin", (c) => {
      const nonce = c.req.query("nonce");
      if (!nonce || !/^[a-f0-9]{64}$/.test(nonce)) return fail(c, 400);
      return c.json({ proof: demoProof(ops, origin(), nonce) });
    });
  }
  let hits: number[] = [];
  api.post("/api/webhooks/tms/:opaqueToken", async (c) => {
    if (!match(c.req.param("opaqueToken"), hook)) return fail(c, 401);
    hits = hits.filter((x) => x > Date.now() - 60000);
    if (hits.length >= 120) return fail(c, 429);
    hits.push(Date.now());
    const r = signal.safeParse(await c.req.json().catch(() => null));
    if (!r.success) return fail(c, 400);
    return c.json({ status: await p.receiveWebhook(r.data) }, 202);
  });
  api.use("/api/*", async (c, next) => {
    if (!match(c.req.header("Authorization") ?? "", "Bearer " + ops))
      return fail(c, 401);
    await next();
  });
  operatorRoutes(api, p, service.requests);
  // These POSTs sit behind the existing operations bearer check. The browser
  // receives only a short-lived, one-use grant and never the operations token.
  if (service.demo) {
    api.post("/api/demo/operator", async (c) => {
      const url = await invite(db, t, "Facilitator", "operator", null, 2);
      return c.json({ path: url.slice(origin().length) });
    });
    api.post("/api/demo/tick", async (c) => {
      if (!service.worker || !service.tick) return fail(c, 404);
      return c.json({
        worked: await service.tick(c.req.query("chat") === "1"),
      });
    });
  }
  if (service.channels) webRoutes(api, service.channels);
  api.post("/api/ndr/sync", async (c) =>
    c.json({ id: await p.syncOpenNdrs() }, 202),
  );
  const view = `select e.id,e.category as reason,e.status,e.occurred,r.id as "caseId",r.status as state from "NDREvent" e join "RescueCase" r on e.id=r.event and e.tenant=r.tenant where e.tenant=$1`;
  api.get("/api/ndr", async (c) => {
    const q = filters.safeParse(c.req.query());
    if (!q.success) return fail(c, 400);
    const { page, limit, status, reason } = q.data;
    return c.json({
      items: (
        await db.query(
          view +
            " and ($2::text is null or e.status=$2) and ($3::text is null or e.category=$3) order by e.occurred,e.id limit $4 offset $5",
          [t, status, reason, limit, (page - 1) * limit],
        )
      ).rows,
    });
  });
  for (const [path, query] of [
    ["ndr", view + " and e.id=$2"],
    [
      "sync-runs",
      'select id,status,pages,total,started,finished,error from "SyncRun" where tenant=$1 and id=$2',
    ],
  ]) {
    api.get("/api/" + path + "/:id", async (c) => {
      const id = c.req.param("id");
      if (!z.uuid().safeParse(id).success) return fail(c, 400);
      const result = (await db.query(query, [t, id])).rows[0];
      return result ? c.json(result) : fail(c, 404);
    });
  }
  api.get("/api/shipments/:awb/timeline", async (c) => {
    const q = pagination.safeParse(c.req.query()),
      awb = c.req.param("awb");
    if (!q.success || !token.safeParse(awb).success) return fail(c, 400);
    return c.json({
      items: (
        await db.query(
          `select e.id,e.kind,e.source,e.occurred,e.recorded,e.ref from "TimelineEvent" e join "Shipment" s on e.shipment=s.id and e.tenant=s.tenant where e.tenant=$1 and s.awb=$2 order by e.recorded,e.id limit $3 offset $4`,
          [t, awb, q.data.limit, (q.data.page - 1) * q.data.limit],
        )
      ).rows,
    });
  });
  return api;
}
