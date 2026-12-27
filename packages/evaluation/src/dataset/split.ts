import { hash, normalize } from "./normalize";
import type { Sample } from "../annotations/schema";
// Keep equal normalized dialogues together even if labels or strata disagree.
export function split(samples: Sample[], source: string, seed: number) {
  const rows = samples.map((s) => normalize(s, source)),
    chosen = new Set<string>(),
    used = new Set<string>();
  const strata = Object.groupBy(rows, (x) => x.stratum);
  for (const name of Object.keys(strata).sort()) {
    const groups = [...new Set(strata[name]!.map((x) => x.group))]
      .filter((g) => !used.has(g))
      .sort((a, b) => hash([seed, a]).localeCompare(hash([seed, b])));
    for (const g of groups.slice(0, Math.round(groups.length * 0.25)))
      chosen.add(g);
    for (const g of groups) used.add(g);
  }
  return rows.map((x) => ({
    ...x,
    split: chosen.has(x.group) ? "held-out" : "development",
  }));
}
