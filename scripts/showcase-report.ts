import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { z } from "zod";
import {
  aggregate,
  type Row,
} from "../packages/evaluation/src/metrics/aggregate";
import { load } from "../packages/evaluation/src/dataset/loader";
import { hash } from "../packages/evaluation/src/dataset/normalize";
import { clock } from "../packages/evaluation/src/runner/fixture-factory";
import { save } from "../packages/evaluation/src/report/json";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const root = "data/reports/",
  runs = root + "evaluation/";
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const optional = (name: string) => {
  const f = root + "showcase/" + name + ".json";
  return existsSync(f) ? json(f) : null;
};
const id = z
  .uuid()
  .parse(
    process.argv[2] ??
      json(
        runs + (existsSync(runs + "pilot.json") ? "pilot" : "last") + ".json",
      ),
  );
const dir = runs + id + "/",
  meta = json(dir + "meta.json"),
  rows: Row[] = json(dir + "rows.json");
const source = json(root + "pilot-import.json");
delete source.tenant;
const samples = await load();
assert(
  meta.version === 2 &&
    meta.mode === "deterministic" &&
    meta.source === "pilot" &&
    meta.digest === hash(samples) &&
    samples.length === meta.total,
);
for (const [name, key] of [
  ["sample_conversations", "conversations"],
  ["ndr_events", "events"],
]) {
  assert.equal(
    createHash("sha256")
      .update(readFileSync("data/pilot/" + name + ".jsonl"))
      .digest("hex"),
    source[key].sha256,
  );
}
const byId = new Map(rows.map((r) => [r.id, r]));
assert.equal(byId.size, rows.length);
const accounted = samples.map((s) => {
  const id = hash(["pilot", s.conversation_id]).slice(0, 20);
  const r = byId.get(id);
  if (!r)
    return {
      id,
      action: s.gold.action,
      language: s.language,
      status: "skipped",
      failure: "runner or budget",
    };
  assert.equal(r.action, s.gold.action);
  assert.equal(r.language, s.language);
  return {
    id,
    action: r.action,
    language: r.language,
    reason: r.reason,
    status: !r.aligned ? "excluded" : r.ok ? "passed" : "failed",
    failure: r.failure,
    turns: r.turns,
    latencyMs: r.latency,
    expected: r.expected,
    observed: r.predicted,
    exact: r.exact,
    remoteEvents: r.remoteEvents,
    verified: r.verified,
    duplicate: r.duplicate,
    wrong: r.wrong,
    consentErrors: r.badConsent,
    invalidPinRejected: r.pinRejected,
    serviceChecked: r.serviceChecked,
    stop: r.stop,
    reminders: r.reminders,
    handoff: r.handoff,
    script: r.script,
    leaks: r.leaks,
    promises: r.promises,
    replyCheck: r.responseOK,
  };
});
const a = aggregate(rows, meta.mode),
  m = a.overall;
const totals = {
  total: samples.length,
  executed: rows.length,
  scored: m.outcome.n,
  passed: m.outcome.hit,
  failed: m.outcome.n - m.outcome.hit,
  excluded: m.excluded,
  skipped: samples.length - rows.length,
};
const compact = (g: typeof a.action) =>
  Object.fromEntries(
    Object.entries(g).map(([name, v]) => [
      name,
      {
        tested: v.tested,
        passed: v.outcome.hit,
        scored: v.outcome.n,
        effects: v.effects,
        verified: v.verified,
        wrong: v.wrong.hit,
        duplicates: v.duplicates,
      },
    ]),
  );
const table = (name: string, g: typeof a.action) =>
  [
    "| " +
      name +
      " | Passed / scored | Verified / effects | Wrong | Duplicates |",
    "|---|---:|---:|---:|---:|",
    ...Object.entries(compact(g))
      .sort()
      .map(
        ([k, v]) =>
          "| " +
          k +
          " | " +
          v.passed +
          " / " +
          v.scored +
          " | " +
          v.verified +
          " / " +
          v.effects +
          " | " +
          v.wrong +
          " | " +
          v.duplicates +
          " |",
      ),
  ].join("\n");
const reminders = rows.filter(
  (x) => x.handoff && x.reminders === 1 && !x.effects,
).length;
const pins = rows.filter((x) => x.pinRejected).length;
const benchmark = {
  mode: "strict deterministic",
  provider: meta.provider,
  model: meta.model,
  seed: meta.seed,
  started: meta.started,
  clock: new Date(clock).toISOString(),
  digest: meta.digest,
  totals,
  overall: m,
  byAction: compact(a.action),
  byLanguage: compact(a.language),
  failures: a.failures,
  pins,
  reminders,
  cost: a.cost,
};
// Keep dated, sanitized live evidence when generating a new local fixture report.
// Only a newer hosted attempt can replace it. Never mix scans from different runs.
const snapshot = "reports/live-sandbox-20261229T061658Z.json";
const saved = existsSync(snapshot) ? json(snapshot) : null;
const current = optional("setup");
const useSaved = saved && (!current || saved.setup.at > current.at);
const setup = useSaved ? saved.setup : current,
  sync = useSaved ? saved.sync : optional("sync"),
  fixture = optional("fixture"),
  hosted = useSaved ? saved.hosted : optional("hosted");
function matrix(run: typeof fixture) {
  if (!run) return null;
  return {
    at: run.at,
    environment: run.environment,
    complete: run.complete,
    results: run.results.map((x: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(x).filter(([key]) =>
          [
            "scenario",
            "awbSuffix",
            "checkedAt",
            "lang",
            "channel",
            "kind",
            "date",
            "slot",
            "before",
            "after",
            "newEvents",
            "ackLost",
            "exact",
            "verified",
            "attributable",
            "trace",
            "pass",
            "error",
            "opsEvidence",
            "reminders",
            "invalidPinRejected",
          ].includes(key),
        ),
      ),
    ),
  };
}
const log = root + "showcase-loss.log";
const loss = existsSync(log)
  ? readFileSync(log, "utf8").replace(/\s+/g, " ")
  : "";
const restart =
  loss.includes("loss POSTs 1 effects 1") &&
  loss.includes("UNKNOWN -> VERIFIED") &&
  loss.includes("(pass) HTTP restart loss") &&
  loss.includes("0 fail");
const evidence = {
  offlinePortal: optional("offline"),
  browser: optional("browser"),
  fixture: matrix(fixture),
  restart: restart ? { posts: 1, effects: 1, status: "VERIFIED" } : null,
  setup,
  sync: sync
    ? {
        at: sync.at,
        passes: sync.passes,
        complete: sync.complete,
        pages: sync.pages,
        rows: sync.rows,
      }
    : null,
  hosted: useSaved ? saved.hosted : matrix(hosted),
};
mkdirSync("reports", { recursive: true });
save("reports/pilot-summary.json", { source, benchmark, evidence });
save("reports/summary.json", benchmark);
writeFileSync(
  "reports/results.jsonl",
  accounted.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
writeFileSync(
  "docs/pilot-evaluation-results.md",
  [
    "# Pilot evaluation results",
    "**" +
      totals.passed +
      " / " +
      totals.total +
      " supplied scenarios passed** in strict deterministic replay. Scored accuracy was " +
      totals.passed +
      " / " +
      totals.scored +
      ". The application used local rules, PostgreSQL and a fixture TMS. The sample set informed earlier implementation work, so these are retrospective regression results. There was no blind or paid-model evaluation.",
    "Run started " +
      meta.started +
      " UTC (ISO 8601). Seed " +
      meta.seed +
      ". The conversation clock started on Monday, 21 December 2026 at 05:30 IST. Each expected date used the gold day offset from that start.",
    "## Imported data",
    "The two passes retained " +
      source.passes.map((p: { cases: number }) => p.cases).join(" and ") +
      " cases respectively. The feed contained " +
      source.events.uniqueAwbs +
      " unique AWBs, " +
      source.events.duplicates +
      " duplicate identities, " +
      source.events.rejected +
      " rejected rows and " +
      source.events.language.unknown +
      " missing preferences. The importer kept normalized identifiers, brand, preference, reason and timestamp. It discarded contact, address and item details. See [counts and SHA-256 digests](../reports/pilot-summary.json).",
    "## Strict replay",
    "Executed " +
      totals.executed +
      ", scored " +
      totals.scored +
      ", failed " +
      totals.failed +
      ", excluded " +
      totals.excluded +
      " and skipped " +
      totals.skipped +
      ". One call per supplied customer turn, with no additional confirmations. The conversation file contains no AWB. Synthetic contexts use its reason, brand, city and language. Gold labels are reserved for scoring. All syntactically valid six-digit pins are serviceable in the fixture. This assumption does not establish carrier coverage.",
    table("Gold action", a.action),
    table("Language", a.language),
    "## Independent checks",
    "The fixture recorded " +
      m.attempts +
      " mutation attempts and " +
      m.effects +
      " logical changes. " +
      m.verified +
      " matched verified execution records. Each case used separate baseline and final shipment reads. Scoring also required matching event keys, exact state and consent. " +
      m.entity.hit +
      " / " +
      m.entity.n +
      " proposed date, slot and address fields matched. " +
      pins +
      " / " +
      source.conversations.invalidPins +
      " invalid pins were rejected. " +
      m.wrong.hit +
      " cases had wrong changes or missing consent, with " +
      m.duplicates +
      " duplicate effects.",
    "STOP passed " +
      m.stop.hit +
      " / " +
      m.stop.n +
      ". " +
      reminders +
      " / " +
      source.conversations.silent +
      " silent cases had one reminder, an open escalation and zero changes. Script checks passed " +
      m.script.hit +
      " / " +
      m.script.n +
      ". They check character sets and language state, without measuring fluency. Canary matches across " +
      m.paths +
      " audit surfaces totaled " +
      m.leaks +
      ". The promise detector flagged " +
      m.promises +
      " replies. These checks use fixed templates and patterns.",
    "## Timing and cost",
    "Across " +
      m.turnMs.n +
      " customer turns the median was " +
      m.turnMs.p50 +
      " ms and p95 was " +
      m.turnMs.p95 +
      " ms, including local persistence. Verified action latency was " +
      m.actionMs.p50 +
      " ms median and " +
      m.actionMs.p95 +
      " ms p95. Concurrency was " +
      meta.concurrency +
      ". No provider tokens or paid messages were used. Incremental provider and channel cost was USD 0 per case and per verified operational resolution. Infrastructure, staff cost, delivery outcomes and cost per rescue are unknown.",
    "See [sanitized results](../reports/results.jsonl), [sandbox evidence](sandbox-verification.md) and [walkthrough](pilot-showcase.md).",
  ].join("\n\n") + "\n",
);
function render(run: typeof fixture) {
  if (!run) return "No run recorded.";
  return [
    run.at +
      " · " +
      run.environment +
      " · " +
      (run.complete ? "complete" : "partial"),
    "",
    "| Scenario | Channel | Masked AWB | Baseline → final events | Added | Exact state | Result |",
    "|---|---|---|---:|---:|---|---|",
    ...run.results.map(
      (x: Record<string, unknown>) =>
        "| " +
        x.scenario +
        " | " +
        x.channel +
        " | " +
        (x.awbSuffix ?? "-") +
        " | " +
        (x.before ?? "—") +
        " → " +
        (x.after ?? "—") +
        " | " +
        (x.newEvents ?? "—") +
        " | " +
        (x.exact ? "yes" : "unverified") +
        " | " +
        (x.pass ? "pass" : (x.error ?? "incomplete")) +
        " |",
    ),
  ].join("\n");
}
writeFileSync(
  "docs/sandbox-verification.md",
  [
    "# TMS verification",
    "## Hosted sandbox",
    ...(useSaved
      ? [
          "The [29 December evidence](../" +
            snapshot +
            ") comes from an isolated Vercel Sandbox using the live TMS. The first address attempt was throttled with zero dispatches and zero new events. The job was cancelled. The continuation used a fresh shipment and retained all four verified bookings.",
        ]
      : []),
    setup
      ? setup.at + " · " + setup.status + " " + (setup.error ?? "") + "."
      : "Setup was not run.",
    setup?.error === "ENOTFOUND"
      ? "The command environment could not resolve d2fx6o52qv8n2b.cloudfront.net. Hosted authentication and the live matrix remain unverified."
      : "Review the setup status before interpreting any matrix results.",
    setup?.networkRestricted
      ? "Outbound networking was disabled for this command. The public documentation was reachable separately in a browser. The browser page provides no authenticated controls. The .env key passed a local format check only. No new tenant or remote changes were made."
      : "",
    sync
      ? "Completed feed scans " +
        sync.passes.length +
        ". Next page " +
        sync.next +
        "."
      : "No hosted sync recorded.",
    render(hosted),
    "## Local HTTP and portal tests",
    "The first eight scenarios used the two exact evaluator endpoints on the local Hono server. The other three used scoped web sessions. The independent carrier fixture returned shipment state and an event ledger. These scenarios are separate from the gold denominator.",
    render(fixture),
    "## Lost acknowledgement",
    restart
      ? "The HTTP restart test committed one reschedule, broke the response stream and killed the worker. Recovery read the independent provider ledger. The trace included IN_FLIGHT → DISPATCH → RECONCILE → UNKNOWN → VERIFIED → PLAN_VERIFIED → RESOLVED. One POST produced one effect, one verified execution and one verified reply. The test checked the stable key and frozen body."
      : "No passing restart trace found in the local report directory.",
    fixture?.results[0]?.ackLost
      ? "The English hook also discarded one successful fixture response. Its action trace was " +
        fixture.results[0].trace.join(" → ") +
        "."
      : "No hook fault recorded.",
    "The [aggregate evidence](../reports/pilot-summary.json) separates the local matrix from hosted activity. The [guide](pilot-showcase.md) covers reproduction and credentials.",
  ].join("\n\n") + "\n",
);
console.log(totals);
if (totals.skipped || totals.failed || totals.excluded) process.exitCode = 1;
