# TMS verification

## Hosted sandbox

2026-12-27T16:35:46.880Z · authenticated .

Review the setup status before interpreting any matrix results.



Completed feed scans 2. Next page 1.

2026-12-27T16:42:00.024Z · SANDBOX_SHOWCASE · partial

| Scenario | Channel | Masked AWB | Baseline → final events | Added | Exact state | Result |
|---|---|---|---:|---:|---|---|
| English | eval | …0644 | 1 → 2 | 1 | yes | pass |
| Hinglish | eval | …0934 | 1 → 2 | 1 | yes | pass |
| Hindi | eval | …1566 | 1 → 2 | 1 | yes | pass |
| Tamil | eval | …0872 | 1 → 2 | 1 | yes | pass |
| Address | eval | …1540 | 1 → 2 | 1 | yes | pass |
| Prepaid | eval | …1656 | 1 → — | — | unverified | UNVERIFIED |

## Local HTTP and portal tests

The first eight scenarios used the two exact evaluator endpoints on the local Hono server. The other three used scoped web sessions. The independent carrier fixture returned shipment state and an event ledger. These scenarios are separate from the gold denominator.

2026-12-27T16:10:42.489Z · FIXTURE_SHOWCASE · complete

| Scenario | Channel | Masked AWB | Baseline → final events | Added | Exact state | Result |
|---|---|---|---:|---:|---|---|
| English | eval | …EST0 | 0 → 1 | 1 | yes | pass |
| Hinglish | eval | …EST1 | 0 → 1 | 1 | yes | pass |
| Hindi | eval | …EST2 | 0 → 1 | 1 | yes | pass |
| Tamil | eval | …EST3 | 0 → 1 | 1 | yes | pass |
| Address | eval | …EST4 | 0 → 1 | 1 | yes | pass |
| Prepaid | eval | …EST5 | 0 → 1 | 1 | yes | pass |
| Return | eval | …EST6 | 0 → 1 | 1 | yes | pass |
| STOP | eval | …EST7 | 0 → 1 | 1 | yes | pass |
| Takeover | web | …EST8 | 0 → 0 | 0 | yes | pass |
| Silence | web | …EST9 | 0 → 0 | 0 | yes | pass |
| Web booking | web | …ST10 | 0 → 1 | 1 | yes | pass |

## Lost acknowledgement

The HTTP restart test committed one reschedule, broke the response stream and killed the worker. Recovery read the independent provider ledger. The trace included IN_FLIGHT → DISPATCH → RECONCILE → UNKNOWN → VERIFIED → PLAN_VERIFIED → RESOLVED. One POST produced one effect, one verified execution and one verified reply. The test checked the stable key and frozen body.

The English hook also discarded one successful fixture response. Its action trace was PENDING → IN_FLIGHT → UNKNOWN → VERIFIED.

The [aggregate evidence](../reports/pilot-summary.json) separates the local matrix from hosted activity. The [guide](pilot-showcase.md) covers reproduction and credentials.
