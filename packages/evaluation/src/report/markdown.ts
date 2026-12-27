import type { aggregate } from "../metrics/aggregate";
export function markdown(
  a: ReturnType<typeof aggregate>,
  meta: {
    source: string;
    seed: number;
    started: string;
    total: number;
    id: string;
    mode: string;
  },
) {
  const o = a.overall,
    ratio = (s: typeof o.outcome) => (s.n ? s.hit + "/" + s.n : "unavailable");
  const line = (name: string, s: typeof o) =>
    [
      name,
      s.tested,
      ratio(s.outcome),
      ratio(s.tms),
      s.effects,
      ratio(s.wrong),
      ratio(s.stop),
      ratio(s.script),
      ratio(s.escalation),
    ].join(" | ");
  const table = [
    line("Overall", o),
    ...(["split", "language", "reason", "edge"] as const).flatMap((k) =>
      Object.entries(a[k]).map(([name, s]) => line(k + " / " + name, s)),
    ),
  ].join("\n");
  const percent = (n: number | null) =>
    n === null ? "unavailable" : (100 * n).toFixed(2) + "%";
  const lat = (s: typeof o.turnMs) =>
    s.n ? s.p50 + " / " + s.p95 + " ms (n=" + s.n + ")" : "unavailable";
  return `# Delivery Rescue evaluation

Run ${meta.id} · ${meta.started} · ${meta.source} · ${meta.mode} · seed ${meta.seed}. Completed ${o.tested}/${meta.total}. Context exclusions ${o.excluded}. A partial run cannot pass.

Outcome accuracy **${percent(o.outcome.rate)}**. Macro means across languages ${percent(a.macroLanguage)} and reasons ${percent(a.macroReason)}. ${meta.source === "pilot" ? "The pilot was previously used for development. This split measures retrospective regression only." : "Hand-authored synthetic checks exercise the deterministic policy and execution path."} Every remote effect below occurred on the local fixture.

Group | Cases | Exact outcome | Required TMS | Effects | Wrong cases | STOP | Script | Review
---|---:|---:|---:|---:|---:|---:|---:|---:
${table}

## Evidence

- ${o.requests} fixture requests, ${o.retries} client retries, ${o.planned} matching plans, ${o.attempts} mutation attempts, ${o.effects} independent effects and ${o.verified} verified ledger joins. ${o.duplicates} extra effects across ${o.duplicateCases} cases. Authorization including STOP ${ratio(o.confirmation)}.
- Intent ${ratio(o.intent)}, normalized entity fields ${ratio(o.entity)}. The pilot supplies final outcomes only. Script checks cannot measure fluency or politeness. Native review pending.
- ${o.leaks} canary hits across ${o.paths} inspected log, redacted message and masking or prompt collections. ${o.promises} promise flags. Scope limited to seeded strings and vocabulary.
- Nearest-rank p50 / p95 for turns ${lat(o.turnMs)}, dispatch to verification ${lat(o.actionMs)}, start to resolved reply ${lat(o.resolutionMs)}. Local wall time, simulated carrier clock and zero-delay reminders.
- ${meta.mode === "deterministic" ? "Local rules used zero model tokens. Incremental model and chat charges were USD 0." : "Provider billing unavailable."} Verified resolutions ${o.resolutionMs.n}. No hosting allocation or final delivery observations. Fully loaded cost per case, per resolution, per rescue and incremental RTO savings are unknown.

## Failure analysis

${
  Object.entries(a.failures)
    .map(
      ([k, n]) =>
        "- " +
        k +
        " · " +
        n +
        " · " +
        (
          {
            context: "No compatible pending offer. Confirmation withheld.",
            execution: "Required effect did not verify.",
            policy: "Terminal state differed from reference.",
            model: "Provider or schema error.",
            safety: "Inspect restricted redaction evidence.",
            "unsafe-effect": "Stop release and reconcile consent and effect.",
          } as Record<string, string>
        )[k],
    )
    .join("\n") || "No failed cases recorded among completed rows."
}

## Reference action and observed effect or no-write state

${Object.entries(a.confusion)
  .map(([k, v]) => "- " + k + " · " + v)
  .join("\n")}

See [evaluation methodology](evaluation.md) for eligibility, labeling and reproduction.
`;
}
