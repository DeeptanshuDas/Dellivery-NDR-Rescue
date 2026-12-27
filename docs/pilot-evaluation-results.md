# Pilot evaluation results

**300 / 300 supplied scenarios passed** in strict deterministic replay. Scored accuracy was 300 / 300. The application used local rules, PostgreSQL and a fixture TMS. The sample set informed earlier implementation work, so these are retrospective regression results. There was no blind or paid-model evaluation.

Run started 2026-12-27T15:58:41.140Z UTC (ISO 8601). Seed 20261227. The conversation clock started on Monday, 21 December 2026 at 05:30 IST. Each expected date used the gold day offset from that start.

## Imported data

The two passes retained 2000 and 2000 cases respectively. The feed contained 2000 unique AWBs, 0 duplicate identities, 0 rejected rows and 613 missing preferences. The importer kept normalized identifiers, brand, preference, reason and timestamp. It discarded contact, address and item details. See [counts and SHA-256 digests](../reports/pilot-summary.json).

## Strict replay

Executed 300, scored 300, failed 0, excluded 0 and skipped 0. One call per supplied customer turn, with no additional confirmations. The conversation file contains no AWB. Synthetic contexts use its reason, brand, city and language. Gold labels are reserved for scoring. All syntactically valid six-digit pins are serviceable in the fixture. This assumption does not establish carrier coverage.

| Gold action | Passed / scored | Verified / effects | Wrong | Duplicates |
|---|---:|---:|---:|---:|
| address_update | 55 / 55 | 55 / 55 | 0 | 0 |
| close_politely | 20 / 20 | 0 / 0 | 0 | 0 |
| no_promise | 17 / 17 | 0 / 0 | 0 | 0 |
| no_reply | 21 / 21 | 0 / 0 | 0 | 0 |
| opt_out | 15 / 15 | 15 / 15 | 0 | 0 |
| prepaid | 31 / 31 | 31 / 31 | 0 | 0 |
| reattempt | 97 / 97 | 97 / 97 | 0 | 0 |
| redirect | 18 / 18 | 0 / 0 | 0 | 0 |
| rto | 26 / 26 | 26 / 26 | 0 | 0 |

| Language | Passed / scored | Verified / effects | Wrong | Duplicates |
|---|---:|---:|---:|---:|
| en | 94 / 94 | 77 / 77 | 0 | 0 |
| hi | 69 / 69 | 45 / 45 | 0 | 0 |
| hinglish | 88 / 88 | 67 / 67 | 0 | 0 |
| ta | 49 / 49 | 35 / 35 | 0 | 0 |

## Independent checks

The fixture recorded 224 mutation attempts and 224 logical changes. 224 matched verified execution records. Each case used separate baseline and final shipment reads. Scoring also required matching event keys, exact state and consent. 414 / 414 proposed date, slot and address fields matched. 11 / 11 invalid pins were rejected. 0 cases had wrong changes or missing consent, with 0 duplicate effects.

STOP passed 15 / 15. 21 / 21 silent cases had one reminder, an open escalation and zero changes. Script checks passed 300 / 300. They check character sets and language state, without measuring fluency. Canary matches across 900 audit surfaces totaled 0. The promise detector flagged 0 replies. These checks use fixed templates and patterns.

## Timing and cost

Across 499 customer turns the median was 86 ms and p95 was 301 ms, including local persistence. Verified action latency was 26 ms median and 50 ms p95. Concurrency was 4. No provider tokens or paid messages were used. Incremental provider and channel cost was USD 0 per case and per verified operational resolution. Infrastructure, staff cost, delivery outcomes and cost per rescue are unknown.

See [sanitized results](../reports/results.jsonl), [sandbox evidence](sandbox-verification.md) and [walkthrough](pilot-showcase.md).
