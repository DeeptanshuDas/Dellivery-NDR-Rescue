import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { createRuntime } from "../apps/backend/src/runtime";
import { dates, say } from "../packages/agent/src";
import { TmsError } from "../packages/tms-client/src";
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
function save() {
  mkdirSync("data/reports", { recursive: true });
  writeFileSync(
    output,
    JSON.stringify(
      { started, updated: new Date().toISOString(), scope, checks },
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
  if (!args.includes("--live")) return;
  begin("liveConfiguration");
  if (process.env.ENABLE_LIVE_SANDBOX_TESTS !== "true") throw Error("DISABLED");
  const { db, p, env, channels } = createRuntime();
  pass();
  try {
    const auth = { Authorization: "Bearer " + env.OPS_TOKEN };
    begin("sync");
    const run = z.uuid().parse((await json("/api/ndr/sync", {}, auth)).id);
    const deadline = Date.now() + 300000;
    for (;;) {
      const state = await json("/api/sync-runs/" + run, undefined, auth);
      if (state.status === "SUCCEEDED") {
        verify(state.pages > 0 && state.total > 0);
        break;
      }
      verify(state.status !== "FAILED");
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
    begin("carrier");
    const candidates: string[] = [];
    for await (const e of p.client.iterateNdrEvents({
      status: "open",
      per_page: 50,
    })) {
      if (
        e.reason_code === "FUTURE_DELIVERY_REQUESTED" &&
        !candidates.includes(e.awb)
      )
        candidates.push(e.awb);
      if (candidates.length >= 16) break;
    }
    verify(candidates.length >= 4);
    pass();
    for (const lang of languages) {
      begin(lang + ".start");
      let before: Awaited<ReturnType<typeof p.client.getShipment>> | undefined;
      while (candidates.length) {
        const awb = candidates.shift()!;
        const used = await db.query(
          `select 1 from "Shipment" s join "RescueCase" r on (r.tenant,r.shipment)=(s.tenant,s.id) join "Conversation" v on (v.tenant,v.rescue)=(r.tenant,r.id) where s.awb=$1 and s.tenant in ($2,$3) limit 1`,
          [awb, p.tenant, channels.evaluationTenant(env.TMS_API_KEY)],
        );
        if (used.rowCount) continue;
        const item = await p.client.getShipment(awb);
        if (!item.opted_out && !item.next_attempt && item.status === "NDR") {
          before = item;
          break;
        }
      }
      if (!before) throw Error("NO_CANDIDATE");
      const path = "/api/eval/conversations";
      const opened = response
        .extend({ conversation_id: z.uuid() })
        .parse(
          await json(path, { awb: before.awb, tms_api_key: env.TMS_API_KEY }),
        );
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
      begin(lang + ".confirmation");
      let final = "";
      try {
        final = await turn(yes, key);
        verify(final.includes(say(lang, "scheduled")) && final.includes(day));
        pass();
      } finally {
        begin(lang + ".readback");
        const after = await p.client.getShipment(before.awb);
        const previous = new Set(before.timeline.map((y) => y.id));
        const added = after.timeline.filter((x) => !previous.has(x.id));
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
      const again = await p.client.getShipment(before.awb);
      const seen = new Set(before.timeline.map((y) => y.id));
      verify(
        again.timeline.filter((x) => !seen.has(x.id)).length === 1 &&
          again.next_attempt?.date === day &&
          again.next_attempt.slot === slot,
      );
      pass();
    }
  } finally {
    await db.end();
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
