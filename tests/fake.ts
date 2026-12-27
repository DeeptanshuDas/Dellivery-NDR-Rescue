import { Client } from "../packages/tms-client/src";
import type { Event, Snapshot } from "../packages/contracts/src";
export function events(count: number): Event[] {
  return Array.from({ length: count }, (_, i) => ({
    ndr_id: "N" + i,
    awb: "A" + i,
    reason_code: "ADDRESS_ISSUE",
    attempted_at: "2026-12-10T00:00:00Z",
  }));
}
export class Fake {
  time = Date.parse("2026-12-24T00:00:00Z");
  faults: (number | string)[] = [];
  calls: { path: string; time: number; key: string | null; body: unknown }[] =
    [];
  effects: { key: string; path: string; body: string }[] = [];
  hiddenReads = 0;
  rejectPin?: string;
  seed = 1;
  failureRate = 0;
  items = events(1);
  closed: Event[] = [];
  status = "NDR";
  stale = false;
  address?: Snapshot["address"];
  serviceable = true;
  timeline: Snapshot["timeline"] = [];
  slots = new Map<string, number[]>();
  logs: unknown[] = [];
  client(permit = async (_id: string, _delay?: number) => 0, max = 3) {
    return new Client({
      permit,
      max,
      replayMs: 600000,
      master: "master",
      secret: () => "CANARY",
      now: () => this.time,
      sleep: async (ms) => {
        this.time += ms;
      },
      random: () => 0.5,
      log: (x) => this.logs.push(x),
      fetch: this.fetch,
    });
  }
  fetch = async (url: URL, init: RequestInit) => {
    const path = url.pathname,
      headers = new Headers(init.headers),
      key = headers.get("Idempotency-Key"),
      credential = headers.get("Authorization")!;
    this.calls.push({ path, time: this.time, key, body: init.body });
    const slots = (this.slots.get(credential) ?? []).filter(
      (t) => this.time - t < 60000,
    );
    if (slots.length >= 30)
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    slots.push(this.time);
    this.slots.set(credential, slots);
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
    const f =
      this.faults.shift() ??
      (this.seed / 2 ** 32 < this.failureRate ? 503 : 200);
    if (typeof f === "number" && f !== 200)
      return new Response("CANARY", {
        status: f,
        headers: { "Retry-After": "2" },
      });
    if (f === "network") throw Error("CANARY", { cause: { phone: "CANARY" } });
    if (f === "bad") return Response.json({ items: [], next_page: -1 });
    if (path.endsWith("/ndr")) {
      const q = url.searchParams,
        p = Number(q.get("page")),
        n = Number(q.get("per_page"));
      const rows = (
        q.get("status") === "open" ? this.items : this.closed
      ).filter((x) => !q.has("awb") || x.awb === q.get("awb"));
      return Response.json({
        items: rows.slice((p - 1) * n, p * n),
        next_page: f === "cycle" ? p : p * n < rows.length ? p + 1 : null,
      });
    }
    if (path.includes("/pincodes/"))
      return Response.json({
        serviceable:
          this.serviceable && path.split("/").at(-1) !== this.rejectPin,
      });
    if (key) {
      const prior = this.effects.find((e) => e.key === key);
      if (prior && (prior.path !== path || prior.body !== init.body))
        return new Response(null, { status: 409 });
      if (!this.timeline.some((x) => x.idempotency_key === key)) {
        this.effects.push({ key, path, body: String(init.body) });
        this.timeline.push({
          id: "T" + this.timeline.length,
          idempotency_key: key,
          action: path.split("/").at(-1),
          applied: true,
        });
      }
      if (f === "drop") throw Error("CANARY");
      return Response.json(f === "malformed" ? {} : { ok: true });
    }
    const hidden =
      this.stale || (this.effects.length > 0 && this.hiddenReads-- > 0);
    const latest = (kind: string) => {
      const x = this.effects.findLast((e) => e.path.endsWith("/" + kind));
      return !hidden && x ? JSON.parse(x.body) : undefined;
    };
    return Response.json({
      awb: path.split("/").at(-1),
      status: latest("reattempt")
        ? "REATTEMPT_SCHEDULED"
        : latest("rto")
          ? "RTO_CONFIRMED"
          : this.status,
      next_attempt: latest("reattempt"),
      opted_out: !!latest("opt-out"),
      payment_mode: latest("payment-mode") ? "PREPAID_PENDING" : "COD",
      address: latest("address") ?? this.address,
      timeline: hidden ? [] : this.timeline,
    });
  };
}
