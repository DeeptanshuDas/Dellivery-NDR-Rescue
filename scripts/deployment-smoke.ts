import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { createRuntime } from "../apps/backend/src/runtime";
import { verifyDemoOrigin } from "../apps/backend/src/demo-origin";
import { dates, say } from "../packages/agent/src";
import { Vault } from "../packages/database/src";
import { Client, TmsError } from "../packages/tms-client/src";
import { invite } from "../apps/backend/src/portal/session";

const languages = ["en", "hi", "hinglish", "ta"] as const;
const checks: Record<string, string> = Object.fromEntries(
  [
    "frontend",
    "liveness",
    "readiness",
    "portal",
    "sync",
    "dashboard",
    "carrier",
    ...languages.flatMap((l) =>
      ["start", "message", "confirmation", "readback", "replay"].map(
        (k) => l + "." + k,
      ),
    ),
  ].map((k) => [k, "SKIPPED"]),
);
const started = new Date().toISOString();
const output = "data/reports/smoke-" + started.replace(/[:.]/g, "-") + ".json";
let scope = "unknown",
  current = "frontend";
const evidence: Record<string, unknown>[] = [];
function save() {
  mkdirSync("data/reports", { recursive: true });
  writeFileSync(
    output,
    JSON.stringify(
      { started, updated: new Date().toISOString(), scope, checks, evidence },
      null,
      2,
    ),
  );
}
function begin(key: string) {
  current = key;
  checks[key] = "INCONCLUSIVE";
  save();
}
function pass() {
  checks[current] = "PASS";
  save();
}
function verify(condition: unknown): asserts condition {
  if (!condition) throw Error("ASSERTION");
}
const args = process.argv.slice(2).filter((s) => s !== "--");
const response = z.strictObject({
  messages: z.array(z.strictObject({ text: z.string().min(1) })).min(1),
});
async function main() {
  const base = new URL(args[0]!);
  const local = base.hostname === "127.0.0.1" || base.hostname === "localhost";
  verify(
    (base.protocol === "https:" || (local && base.protocol === "http:")) &&
      base.origin === process.env.WEB_ORIGIN &&
      base.href === base.origin + "/",
  );
  scope = local ? "loopback" : "deployed";
  const fetchPath = (path: string, init: RequestInit = {}) =>
    fetch(new URL(path, base), {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(145000),
    });
  const json = async (
    path: string,
    body?: object,
    headers: Record<string, string> = {},
  ) => {
    const r = await fetchPath(path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    verify(r.ok && r.headers.get("content-type")?.includes("application/json"));
    return r.json();
  };
  begin("frontend");
  const page = await fetchPath("/");
  verify(
    page.ok &&
      page.headers.get("content-type")?.includes("text/html") &&
      (await page.text()).includes("DeliveryRescue"),
  );
  pass();
  begin("liveness");
  for (const [key, path, field, value] of [
    ["liveness", "/health/live", "live", true],
    ["readiness", "/health/ready", "ready", true],
    ["portal", "/api/portal/status", "database", "connected"],
  ] as const) {
    begin(key);
    try {
      verify((await json(path))[field] === value);
      pass();
    } catch (error) {
      checks[key] = error instanceof TypeError ? "BLOCKED" : "FAIL";
      process.exitCode = 1;
    }
  }
  if (process.exitCode) return;
  const remote = args.find((x) => x.startsWith("--hosted-language="));
  const selected = remote
    ? z.enum(languages).parse(remote.split("=")[1])
    : undefined;
  if (selected) verify(args.includes("--live") && !args.includes("--attended"));
  if (!local && (args.includes("--attended") || args.includes("--live"))) {
    begin("originVerification");
    await verifyDemoOrigin(base.origin, process.env.OPS_TOKEN);
    pass();
  }
  if (args.includes("--attended") || selected) {
    begin("operatorConfiguration");
    verify(
      (selected || !args.includes("--live")) &&
        !local &&
        /^[\w-]{32,128}$/.test(process.env.OPS_TOKEN ?? ""),
    );
    pass();
    const auth = { Authorization: "Bearer " + process.env.OPS_TOKEN };
    begin("worker");
    const status = await json("/api/portal/status");
    verify(status.worker === "active" && status.database === "connected");
    pass();
    begin("queue");
    const rows = await json("/api/ndr?status=open&limit=1", undefined, auth);
    const item = rows.items[0];
    verify(z.uuid().safeParse(item?.caseId).success);
    pass();
    checks.sync =
      status.lastSync && status.carrier === "last sync succeeded"
        ? "PASS"
        : "INCONCLUSIVE";
    begin("invitation");
    const { path } = await json("/api/demo/operator", {}, auth);
    verify(/^\/ops#invite=[0-9a-f]{64}$/.test(path));
    const exchange = () =>
      fetchPath("/api/portal/exchange", {
        method: "POST",
        headers: {
          Origin: base.origin,
          "X-Rescue": "1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ token: path.split("=")[1], conversation: null }),
      });
    const grant = await exchange();
    const cookie = grant.headers.get("set-cookie")?.split(";")[0];
    verify(grant.ok && cookie && (await exchange()).status === 401);
    pass();
    begin("dashboard");
    const queue = await json(
      "/api/portal/ops/cases",
      {},
      { Cookie: cookie, Origin: base.origin, "X-Rescue": "1" },
    );
    const detail = await json(
      "/api/portal/ops/cases/" + item.caseId,
      undefined,
      { Cookie: cookie },
    );
    verify(
      queue.identity.role === "operator" &&
        queue.total > 0 &&
        queue.total === queue.metrics.eligible + queue.metrics.excluded &&
        detail.demo &&
        detail.row.id === item.caseId &&
        detail.row.reason === item.reason &&
        detail.timeline.length,
    );
    pass();
    for (const [key, suffix] of [
      ["startRoute", ""],
      ["messageRoute", "/" + crypto.randomUUID() + "/messages"],
    ] as const) {
      begin(key);
      const route = await fetchPath("/api/eval/conversations" + suffix, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (route.status === 404) checks[key] = "BLOCKED";
      else {
        verify(
          route.status === 400 &&
            route.headers.get("content-type")?.includes("application/json"),
        );
        pass();
      }
    }
    if (
      Object.values(checks).some((x) => x === "BLOCKED" || x === "INCONCLUSIVE")
    )
      process.exitCode = 1;
    if (process.exitCode || !selected) return;
    begin("liveConfiguration");
    verify(process.env.ENABLE_LIVE_SANDBOX_TESTS === "true");
    const binding = await Bun.file(
      "data/reports/showcase/dedicated.json",
    ).json();
    const secret = process.env.TMS_API_KEY;
    verify(
      secret &&
        new Vault(binding.master).digest(secret) === binding.fingerprint,
    );
    let next = 0;
    const client = new Client({
      master: binding.master,
      secret: () => secret,
      timeout: 20000,
      permit: async (_fp, cooldown) => {
        if (cooldown) next = Math.max(next, Date.now() + cooldown);
        const wait = Math.max(0, next - Date.now());
        if (!wait) next = Date.now() + 2600;
        return wait;
      },
      fetch: (url, init) => {
        verify(
          url.origin === "https://d2fx6o52qv8n2b.cloudfront.net" &&
            init.method === "GET",
        );
        return fetch(url, { ...init, redirect: "error" });
      },
    });
    pass();
    return bookings(client, secret, [selected], async (awb) => {
      const result = await json(
        "/api/portal/ops/cases",
        { search: awb },
        { Cookie: cookie, Origin: base.origin, "X-Rescue": "1" },
      );
      const row = result.items[0];
      return (
        result.total !== 1 ||
        row.conversation ||
        row.blocked ||
        row.owner !== "UNASSIGNED" ||
        row.reason !== "FUTURE_DELIVERY_REQUESTED" ||
        !["QUEUED", "READY_FOR_CONVERSATION"].includes(row.status)
      );
    });
  }
  if (!args.includes("--live")) return;
  begin("liveConfiguration");
  if (process.env.ENABLE_LIVE_SANDBOX_TESTS !== "true") throw Error("DISABLED");
  const { db, p, env, channels } = createRuntime();
  pass();
  try {
    const auth = { Authorization: "Bearer " + env.OPS_TOKEN };
    begin("sync");
    const run = z.uuid().parse((await json("/api/ndr/sync", {}, auth)).id);
    // Reset the idle timeout only when the worker commits another page.
    let deadline = Date.now() + 300000,
      pages = 0;
    for (;;) {
      const state = await json("/api/sync-runs/" + run, undefined, auth);
      if (state.status === "SUCCEEDED") {
        verify(state.pages > 0 && state.total > 0);
        break;
      }
      verify(state.status !== "FAILED");
      if (state.pages > pages) {
        pages = state.pages;
        deadline = Date.now() + 300000;
      }
      if (Date.now() > deadline) throw Error("TIMEOUT");
      await Bun.sleep(3000);
    }
    pass();
    begin("dashboard");
    const link = await invite(db, p.tenant, "Smoke", "viewer", null, 2);
    const headers = {
      Origin: base.origin,
      "X-Rescue": "1",
      "Content-Type": "application/json",
    };
    const grant = await fetchPath("/api/portal/exchange", {
      method: "POST",
      headers,
      body: JSON.stringify({
        token: new URL(link).hash.slice(8),
        conversation: null,
      }),
    });
    const cookie = grant.headers.get("set-cookie")?.split(";")[0];
    verify(grant.ok && cookie);
    const queue = await json(
      "/api/portal/ops/cases",
      {},
      { ...headers, Cookie: cookie },
    );
    const rows = await json("/api/ndr?status=open&limit=1", undefined, auth);
    verify(
      rows.items.length === 1 &&
        queue.total > 0 &&
        queue.total === queue.metrics.eligible + queue.metrics.excluded,
    );
    const detail = await json(
      "/api/portal/ops/cases/" + z.uuid().parse(rows.items[0].caseId),
      undefined,
      { Cookie: cookie },
    );
    verify(
      detail.row.id === rows.items[0].caseId &&
        detail.row.reason === rows.items[0].reason &&
        detail.timeline.length > 0,
    );
    pass();
    await bookings(p.client, env.TMS_API_KEY, languages, async (awb) => {
      const used = await db.query(
        `select 1 from "Shipment" s join "RescueCase" r on (r.tenant,r.shipment)=(s.tenant,s.id) join "Conversation" v on (v.tenant,v.rescue)=(r.tenant,r.id) where s.awb=$1 and s.tenant in ($2,$3) limit 1`,
        [awb, p.tenant, channels.evaluationTenant(env.TMS_API_KEY)],
      );
      return !!used.rowCount;
    });
  } finally {
    await db.end();
  }
  async function bookings(
    client: Client,
    secret: string,
    requested: readonly (typeof languages)[number][],
    unavailable: (awb: string) => Promise<boolean>,
  ) {
    begin("carrier");
    const { events } =
      await import("../packages/evaluation/src/dataset/loader");
    const pilot = new Set((await events()).map((x) => x.awb));
    verify(pilot.size > 0);
    const archive = "data/reports/showcase/";
    mkdirSync(archive, { recursive: true });
    const reservation = (awb: string) =>
      archive +
      "reserved-" +
      new Bun.CryptoHasher("sha256").update(awb).digest("hex") +
      ".json";
    const candidates: string[] = [];
    const preferred = new Map<string, string>();
    for await (const e of client.iterateNdrEvents({
      status: "open",
      per_page: 50,
    })) {
      if (
        e.reason_code === "FUTURE_DELIVERY_REQUESTED" &&
        !pilot.has(e.awb) &&
        !existsSync(reservation(e.awb)) &&
        !candidates.includes(e.awb)
      ) {
        candidates.push(e.awb);
        preferred.set(e.awb, e.customer?.preferred_language ?? "en");
      }
      if (
        candidates.length >= 16 ||
        (selected &&
          candidates.length >= 4 &&
          candidates.some(
            (x) =>
              preferred.get(x) === (selected === "hinglish" ? "en" : selected),
          ))
      )
        break;
    }
    verify(candidates.length >= 4);
    pass();
    for (const lang of requested) {
      const match = (awb: string) =>
        Number(preferred.get(awb) === (lang === "hinglish" ? "en" : lang));
      candidates.sort((a, b) => match(b) - match(a));
      if (lang !== requested[0]) await Bun.sleep(61000);
      begin(lang + ".start");
      let before: Awaited<ReturnType<typeof client.getShipment>> | undefined;
      while (candidates.length) {
        const awb = candidates.shift()!;
        if (await unavailable(awb)) continue;
        const item = await client.getShipment(awb);
        if (
          !item.opted_out &&
          !item.next_attempt &&
          item.status === "NDR" &&
          item.payment_mode === "COD"
        ) {
          before = item;
          break;
        }
      }
      if (!before) throw Error("NO_CANDIDATE");
      writeFileSync(
        reservation(before.awb),
        JSON.stringify({
          at: new Date().toISOString(),
          reason: "FUTURE_DELIVERY_REQUESTED",
          lang,
        }),
        { flag: "wx" },
      );
      const proof: Record<string, unknown> = {
        lang,
        masked: before.awb.slice(-4),
        before: before.timeline.length,
      };
      evidence.push(proof);
      save();
      const path = "/api/eval/conversations";
      const opened = response
        .extend({ conversation_id: z.uuid() })
        .parse(await json(path, { awb: before.awb, tms_api_key: secret }));
      pass();
      const turn = async (text: string, key: string) =>
        response.parse(
          await json(
            path + "/" + opened.conversation_id + "/messages",
            { text },
            { "Idempotency-Key": key },
          ),
        ).messages[0]!.text;
      const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
      const day = dates(Date.now()).find((d) => d > today)!;
      const slot = lang === "hinglish" ? "evening" : "morning";
      const tomorrow = new Date(Date.now() + 19800000 + 86400000)
        .toISOString()
        .slice(0, 10);
      const prefix =
        day === tomorrow
          ? { en: "tomorrow", hi: "कल", hinglish: "kal", ta: "நாளை" }[lang]
          : day;
      begin(lang + ".message");
      const proposal = await turn(
        prefix + " " + say(lang, slot),
        crypto.randomUUID(),
      );
      verify(
        proposal.includes(day) &&
          proposal.includes(say(lang, slot)) &&
          proposal.includes(say(lang, "confirm")),
      );
      pass();
      const yes = { en: "yes", hi: "हाँ", hinglish: "haan", ta: "ஆம்" }[lang],
        key = crypto.randomUUID();
      Object.assign(proof, { day, slot });
      begin(lang + ".confirmation");
      let final = "";
      try {
        final = await turn(yes, key);
        verify(final.includes(say(lang, "scheduled")) && final.includes(day));
        pass();
      } finally {
        begin(lang + ".readback");
        const after = await client.getShipment(before.awb);
        const previous = new Set(before.timeline.map((y) => y.id));
        const added = after.timeline.filter((x) => !previous.has(x.id));
        Object.assign(proof, {
          after: after.timeline.length,
          added: added.length,
          checkedAt: new Date().toISOString(),
        });
        verify(
          after.status === "REATTEMPT_SCHEDULED" &&
            after.next_attempt?.date === day &&
            after.next_attempt.slot === slot &&
            added.length === 1 &&
            "event" in added[0]! &&
            added[0].event === "REATTEMPT_SCHEDULED",
        );
        pass();
      }
      begin(lang + ".replay");
      verify((await turn(yes, key)) === final);
      const again = await client.getShipment(before.awb);
      const seen = new Set(before.timeline.map((y) => y.id));
      proof.afterReplay = again.timeline.length;
      verify(
        again.timeline.filter((x) => !seen.has(x.id)).length === 1 &&
          again.next_attempt?.date === day &&
          again.next_attempt.slot === slot,
      );
      pass();
    }
  }
}
try {
  await main();
} catch (e) {
  if (checks[current] !== "PASS")
    checks[current] =
      e instanceof TmsError || e instanceof TypeError
        ? "BLOCKED"
        : e instanceof Error && e.message === "ASSERTION"
          ? "FAIL"
          : "INCONCLUSIVE";
  process.exitCode = 1;
} finally {
  save();
  console.log({ output, scope, checks });
}
