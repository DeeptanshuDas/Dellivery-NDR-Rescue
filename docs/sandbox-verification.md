# TMS verification

## Deployed evaluator on 31 December 2026

[Production evidence](../reports/vercel-smoke-20261230T185525Z.json) covers four bookings through the public evaluator endpoints. Each used the approved dedicated key. The test runner checked current eligibility, excluded pilot and reserved shipments, verified the exact proposed date and slot, and read the carrier ledger independently before and after replay.

| Language | Masked shipment | Date | Slot | Initial events | After booking | After replay |
| --- | --- | --- | --- | ---: | ---: | ---: |
| English | …0018 | 2027-01-01 | morning | 1 | 2 | 2 |
| Hindi | …0035 | 2027-01-01 | morning | 1 | 2 | 2 |
| Hinglish | …0019 | 2027-01-01 | evening | 1 | 2 | 2 |
| Tamil | …0007 | 2027-01-01 | morning | 1 | 2 | 2 |

The first English attempt on …0014 ended before confirmation. The carrier showed one existing event and no next attempt. That shipment stayed reserved. The successful English check used …0018. Hinglish and Tamil each had one independently verified new event when the runner lacked the first confirmation response. Reusing the original key recovered the response. The subsequent replay preserved the same event ID and delivery slot.

## Live sandbox on 29 December 2026

[Sanitized per-case evidence](../reports/live-sandbox-20261229T061658Z.json) · [Hosted service smoke test](../reports/vercel-smoke-20261229T063743Z.json)

The test runner ran inside a temporary Vercel Sandbox. It used an isolated PostgreSQL database, local language rules and the dedicated live carrier API. It excluded pilot shipments and previous reservations. Two scans each read 1,996 open events across 40 pages. The second scan matched all 1,996 without creating another case. The table describes the isolated evaluation. The production portal has a separate queue.

| Scenario | Channel | Masked shipment | Events before | Events after | Verified |
| --- | --- | --- | ---: | ---: | --- |
| English | eval | …1442 | 1 | 2 | Yes |
| Hinglish | eval | …1303 | 1 | 2 | Yes |
| Hindi | eval | …0024 | 1 | 2 | Yes |
| Tamil | eval | …1481 | 1 | 2 | Yes |
| Address | eval | …0127 | 1 | 2 | Yes |
| Prepaid | eval | …0696 | 1 | 2 | Yes |
| Return | eval | …1901 | 1 | 2 | Yes |
| STOP | eval | …0664 | 1 | 2 | Yes |
| Takeover | web | …1105 | 1 | 1 | Yes |
| Silence | web | …1609 | 1 | 1 | Yes |
| Web booking | web | …1924 | 1 | 2 | Yes |

Nine actions required one dispatch each. English lost its acknowledgement and recovered from UNKNOWN to VERIFIED with one new carrier event. The invalid pincode left the shipment unchanged. The successful address change used a fresh shipment after an earlier attempt on …0829 hit a rate limit before dispatch. That earlier check saw no new event, and its pending job was cancelled. The four successful language cases were retained across this interruption.

Prepaid reached payment pending. STOP recorded one opt-out. Human takeover left the carrier unchanged. Silence produced one reminder and operator review using shortened timers. Neither a payment settlement nor a delivered parcel was measured.

## Earlier hosted sandbox on 27 December 2026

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
