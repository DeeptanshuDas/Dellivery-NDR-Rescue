import type { Result } from "../runner/scenario-runner";
import { cost } from "./cost";
export type Row = Result & {
  id: string;
  split: string;
  edge: string;
  label: string;
};
export function latency(samples: number[]) {
  const a = samples.toSorted((x, y) => x - y);
  return {
    n: a.length,
    p50: a[Math.ceil(a.length * 0.5) - 1] ?? null,
    p95: a[Math.ceil(a.length * 0.95) - 1] ?? null,
  };
}
function score(rows: Row[]) {
  const valid = rows.filter((x) => x.aligned),
    required = valid.filter((x) => x.expected),
    stops = rows.filter((x) => x.stop !== null);
  const sum = (f: (x: Row) => number) => rows.reduce((a, x) => a + f(x), 0);
  const entities = valid.flatMap((x) => x.entities),
    pairs = valid.flatMap((x) => x.intentPairs);
  const rate = (hit: number, n: number) => ({
    hit,
    n,
    rate: n ? hit / n : null,
  });
  const effects = sum((x) => x.effects),
    resolved = rows.filter((x) => x.resolved);
  return {
    tested: rows.length,
    excluded: rows.length - valid.length,
    outcome: rate(valid.filter((x) => x.ok).length, valid.length),
    intent: rate(pairs.filter(([a, b]) => a === b).length, pairs.length),
    entity: rate(entities.filter(Boolean).length, entities.length),
    tms: rate(required.filter((x) => x.tms).length, required.length),
    planned: required.filter((x) => x.planned).length,
    wrong: rate(
      rows.filter((x) => x.wrong || x.badConsent).length,
      rows.length,
    ),
    duplicates: sum((x) => x.duplicate),
    duplicateCases: rows.filter((x) => x.duplicate).length,
    effects,
    verified: sum((x) => x.verified),
    attempts: sum((x) => x.attempts),
    confirmation: rate(effects - sum((x) => x.badConsent), effects),
    stop: rate(stops.filter((x) => x.stop).length, stops.length),
    leaks: sum((x) => x.leaks),
    paths: sum((x) => x.paths),
    promises: sum((x) => x.promises),
    script: rate(rows.filter((x) => x.script).length, rows.length),
    escalation: rate(valid.filter((x) => x.review).length, valid.length),
    requests: sum((x) => x.requests),
    retries: sum((x) => x.retries),
    modelErrors: sum((x) => x.modelErrors),
    turnMs: latency(rows.flatMap((x) => x.latency)),
    actionMs: latency(rows.flatMap((x) => x.actionMs)),
    resolutionMs: latency(resolved.map((x) => x.duration)),
  };
}
export function aggregate(rows: Row[], mode: string) {
  const overall = score(rows),
    groups = (key: "action" | "reason" | "language" | "edge" | "split") =>
      Object.fromEntries(
        Object.entries(Object.groupBy(rows, (x) => x[key])).map(([k, v]) => [
          k,
          score(v!),
        ]),
      );
  const language = groups("language"),
    reason = groups("reason");
  const macro = (g: typeof language) => {
    const values = Object.values(g)
      .map((v) => v.outcome.rate)
      .filter((x) => x !== null);
    return values.length
      ? values.reduce((a, x) => a + x, 0) / values.length
      : null;
  };
  const counts = (keys: string[]) =>
    Object.fromEntries(
      Object.entries(Object.groupBy(keys, (x) => x)).map(([k, v]) => [
        k,
        v!.length,
      ]),
    );
  return {
    mode,
    overall,
    cost: cost(mode, rows.length, overall.resolutionMs.n),
    macroLanguage: macro(language),
    macroReason: macro(reason),
    language,
    reason,
    action: groups("action"),
    edge: groups("edge"),
    split: groups("split"),
    confusion: counts(
      rows.filter((x) => x.aligned).map((x) => x.action + " -> " + x.predicted),
    ),
    intentConfusion: counts(
      rows.flatMap((x) => x.intentPairs.map((p) => p.join(" -> "))),
    ),
    failures: counts(rows.flatMap((x) => (x.failure ? [x.failure] : []))),
  };
}
