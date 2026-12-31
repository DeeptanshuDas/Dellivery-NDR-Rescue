import { setTimeout as sleep } from "node:timers/promises";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { page, shipment, pin, token, validate, type Action } from "contracts";
export const base = "https://d2fx6o52qv8n2b.cloudfront.net";
type Options = {
  secret: () => string;
  master: string;
  permit: (fingerprint: string, cooldown?: number) => Promise<number>;
  fetch?: (url: URL, init: RequestInit) => Promise<Response>;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
  random?: () => number;
  max?: number;
  // Explicit provider guarantee only. Never infer a retention window from header support.
  replayMs?: number;
  durable?: boolean;
  timeout?: number;
  signal?: AbortSignal;
  log?: (data: Record<string, string | number>) => void;
};
export type Context = {
  operationId: string;
  idempotencyKey: string;
  beforeSend?: () => Promise<void>;
};
export class TmsError extends Error {
  ambiguous = false;
  retryMs = 0;
  constructor(
    public category: string,
    public endpoint: string,
    public status = 0,
    public retryable = false,
  ) {
    super(category);
  }
}
export function retryAfter(value: string | null, now: number) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}
async function decode<T>(r: Response, s: z.ZodType<T>, path: string) {
  const reader = r.body?.getReader();
  if (!reader || !r.headers.get("content-type")?.includes("json")) {
    await reader?.cancel();
    throw new TmsError("protocol", path);
  }
  let data = "",
    size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 1048576) {
      await reader.cancel();
      throw new TmsError("protocol", path);
    }
    data += decoder.decode(value, { stream: true });
  }
  try {
    return s.parse(JSON.parse(data + decoder.decode()));
  } catch {
    throw new TmsError("protocol", path);
  }
}
function safePath(x: string) {
  if (!token.safeParse(x).success) throw new TmsError("validation", "path");
  return encodeURIComponent(x);
}
type Query = { status: "open" | "closed"; per_page: number; awb?: string };
const queue: { key: string; priority: boolean; start: () => void }[] = [];
const active = new Map<string, number>();
let total = 0,
  tick = 0;
function pump() {
  while (total < 12) {
    const available = queue.filter((x) => (active.get(x.key) ?? 0) < 3);
    const item =
      (++tick % 4 ? available.find((x) => x.priority) : undefined) ??
      available[0];
    if (!item) return;
    queue.splice(queue.indexOf(item), 1);
    total++;
    active.set(item.key, (active.get(item.key) ?? 0) + 1);
    item.start();
  }
}
export class Client {
  constructor(private o: Options) {}
  get replayMs() {
    return this.o.replayMs ?? 0;
  }
  get budget() {
    return this.o.max ?? 5;
  }
  forJob(signal?: AbortSignal) {
    return new Client({
      ...this.o,
      signal:
        this.o.signal && signal
          ? AbortSignal.any([this.o.signal, signal])
          : (signal ?? this.o.signal),
      durable: true,
      max: 1,
    });
  }
  now = () => this.o.now?.() ?? Date.now();
  private async request<T>(
    path: string,
    endpoint: string,
    s: z.ZodType<T>,
    body?: unknown,
    ctx?: Context,
    anonymous = false,
  ) {
    const o = this.o,
      key = anonymous ? "" : o.secret(),
      fp = createHmac("sha256", o.master).update(key).digest("hex");
    const payload = JSON.stringify(body),
      deadline = this.now() + (ctx ? 90000 : 120000),
      max = body && !ctx ? 1 : (o.max ?? 5);
    const wait = async (ms: number) => {
      if (this.now() + ms >= deadline || o.signal?.aborted)
        throw new TmsError("budget", endpoint, 0, true);
      if (ms > 0) await (o.sleep ?? sleep)(ms);
    };
    for (let attempt = 1; ; attempt++) {
      const start = this.now();
      let permitWait = 0;
      let error = new TmsError("network", endpoint, 0, true),
        delay = Math.floor(
          (o.random ?? Math.random)() *
            Math.min(30000, 500 * 2 ** (attempt - 1)),
        );
      await new Promise<void>((resolve) => {
        queue.push({
          key: fp,
          priority: endpoint !== "ndr" || path.includes("awb="),
          start: resolve,
        });
        pump();
      });
      try {
        await wait(0);
        let ms: number;
        while ((ms = await o.permit(fp)) > 0) {
          if (o.durable) {
            const e = new TmsError("throttle", endpoint, 429, true);
            e.retryMs = ms;
            throw e;
          }
          permitWait += ms;
          await wait(ms);
        }
        await wait(0);
        if (ctx && endpoint === "reattempt")
          validate({ kind: endpoint, body }, this.now());
        await ctx?.beforeSend?.();
        const timeout = AbortSignal.timeout(
          Math.max(1, Math.min(o.timeout ?? 10000, deadline - this.now())),
        );
        try {
          const r = await (o.fetch ?? fetch)(new URL("/v1/" + path, base), {
            method: body ? "POST" : "GET",
            headers: {
              ...(anonymous ? {} : { Authorization: "Bearer " + key }),
              ...(ctx ? { "Idempotency-Key": ctx.idempotencyKey } : {}),
              "Content-Type": "application/json",
            },
            body: payload,
            redirect: "error",
            signal: o.signal ? AbortSignal.any([timeout, o.signal]) : timeout,
          });
          if (r.ok) {
            const value = await decode(r, s, endpoint);
            o.log?.({
              endpoint,
              attempt,
              permitWait,
              elapsed: this.now() - start,
              outcome: "ok",
            });
            return value;
          }
          const n = r.status;
          error = new TmsError(
            n === 429
              ? "throttle"
              : n >= 500
                ? "server"
                : n === 401 || n === 403
                  ? "auth"
                  : n === 404
                    ? "missing"
                    : n === 409
                      ? "conflict"
                      : "validation",
            endpoint,
            n,
            n === 429 || n >= 500,
          );
          if (n === 429) {
            delay = Math.max(
              1,
              delay,
              retryAfter(r.headers.get("Retry-After"), this.now()),
            );
            error.retryMs = delay;
            await o.permit(fp, delay);
          }
          await r.body?.cancel();
        } catch (e) {
          if (e instanceof TmsError) error = e;
          else if (timeout.aborted)
            error = new TmsError("timeout", endpoint, 0, true);
          else error = new TmsError("network", endpoint, 0, true);
        }
      } finally {
        total--;
        if (active.get(fp) === 1) active.delete(fp);
        else active.set(fp, active.get(fp)! - 1);
        pump();
      }
      o.log?.({
        endpoint,
        attempt,
        permitWait,
        elapsed: this.now() - start,
        outcome: error.category,
        retryMs: error.retryMs,
      });
      error.ambiguous = !!ctx && attempt > 1;
      if (
        !error.retryable ||
        attempt >= max ||
        o.signal?.aborted ||
        (ctx &&
          error.category !== "throttle" &&
          (error.category !== "server" || attempt >= 2))
      )
        throw error;
      await wait(delay);
    }
  }
  listNdrEvents(q: Query & { page: number }) {
    const parsed = z
      .object({
        status: z.enum(["open", "closed"]),
        page: z.int().positive(),
        per_page: z.int().min(1).max(50),
        awb: token.optional(),
      })
      .safeParse(q);
    if (!parsed.success) throw new TmsError("validation", "ndr");
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(parsed.data))
      if (v !== undefined) params.set(k, String(v));
    return this.request("ndr?" + params, "ndr", page);
  }
  async *pageBatches(q: Query, first = 1) {
    let cursor: number | null = first;
    const seen = new Set<number>();
    while (cursor !== null) {
      if (seen.has(cursor) || seen.size >= 1000)
        throw new TmsError("incomplete", "ndr");
      seen.add(cursor);
      const result: z.infer<typeof page> = await this.listNdrEvents({
        ...q,
        page: cursor,
      });
      if (result.items.some((x) => x.status && x.status !== q.status))
        throw new TmsError("identity", "ndr");
      yield result;
      cursor = result.next_page;
    }
  }
  async *pages(q: Query, first = 1) {
    for await (const batch of this.pageBatches(q, first)) yield batch.items;
  }
  async *iterateNdrEvents(q: Query) {
    for await (const items of this.pages(q)) yield* items;
  }
  async getShipment(awb: string) {
    const x = await this.request(
      "shipments/" + safePath(awb),
      "shipment",
      shipment,
    );
    if (x.awb !== awb) throw new TmsError("identity", "shipment");
    return x;
  }
  checkPincode(p: string) {
    if (!pin.safeParse(p).success) throw new TmsError("validation", "pincode");
    return this.request(
      "pincodes/" + p,
      "pincode",
      z
        .object({
          serviceable: z.boolean(),
          valid: z.boolean().optional(),
          pincode: z.literal(p).optional(),
        })
        .transform((x) => ({
          serviceable: x.serviceable && x.valid !== false,
        })),
    );
  }
  write(awb: string, input: Action, ctx: Context) {
    if (!token.safeParse(ctx.idempotencyKey).success || !ctx.operationId)
      throw new TmsError("validation", "write");
    const a = validate(input, this.now());
    return this.request(
      "shipments/" + safePath(awb) + "/" + a.kind,
      a.kind,
      z.union([
        z.object({ ok: z.literal(true) }),
        z.object({ awb: z.literal(awb), status: token }),
      ]),
      a.body,
      ctx,
    );
  }
  scheduleReattempt(
    awb: string,
    body: Extract<Action, { kind: "reattempt" }>["body"],
    ctx: Context,
  ) {
    return this.write(awb, { kind: "reattempt", body }, ctx);
  }
  updateAddress(
    awb: string,
    body: Extract<Action, { kind: "address" }>["body"],
    ctx: Context,
  ) {
    return this.write(awb, { kind: "address", body }, ctx);
  }
  switchToPrepaid(awb: string, ctx: Context) {
    return this.write(
      awb,
      { kind: "payment-mode", body: { mode: "prepaid" } },
      ctx,
    );
  }
  confirmRto(awb: string, body: { reason: string }, ctx: Context) {
    return this.write(awb, { kind: "rto", body }, ctx);
  }
  optOut(awb: string, ctx: Context) {
    return this.write(awb, { kind: "opt-out", body: {} }, ctx);
  }
  registerWebhook(url: string) {
    if (!z.url({ protocol: /^https$/ }).safeParse(url).success)
      throw new TmsError("validation", "webhooks");
    return this.request("webhooks", "webhooks", z.object({ id: token }), {
      url,
    });
  }
  sandboxTenant(name: string, enabled: boolean) {
    if (!enabled) throw Error("DISABLED");
    return this.request(
      "sandbox/tenants",
      "tenant",
      z.record(z.string(), z.unknown()),
      { name },
      undefined,
      true,
    );
  }
  sandboxNdr(
    input: { reason_code: string; language: string; customer_name: string },
    enabled: boolean,
  ) {
    if (!enabled) throw Error("DISABLED");
    return this.request(
      "sandbox/ndr",
      "fixture",
      z.object({ awb: token, ndr_id: token }),
      input,
    );
  }
}
