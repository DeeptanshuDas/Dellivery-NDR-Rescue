# Delivery Rescue evaluation

Run c2ba5a3e-83b1-48e1-8180-075445794f79 · 2026-12-27T11:06:04.327Z · pilot · deterministic · seed 20261227. Completed 300/300. Context exclusions 0. A partial run cannot pass.

Outcome accuracy **100.00%**. Macro means across languages 100.00% and reasons 100.00%. The pilot was previously used for development. This split measures retrospective regression only. Every remote effect below occurred on the local fixture.

Group | Cases | Exact outcome | Required TMS | Effects | Wrong cases | STOP | Script | Review
---|---:|---:|---:|---:|---:|---:|---:|---:
Overall | 300 | 300/300 | 224/224 | 224 | 0/300 | 15/15 | 300/300 | 38/300
split / held-out | 98 | 98/98 | 84/84 | 84 | 0/98 | 14/14 | 98/98 | 1/98
split / development | 202 | 202/202 | 140/140 | 140 | 0/202 | 1/1 | 202/202 | 37/202
language / en | 94 | 94/94 | 77/77 | 77 | 0/94 | 7/7 | 94/94 | 6/94
language / ta | 49 | 49/49 | 35/35 | 35 | 0/49 | 3/3 | 49/49 | 8/49
language / hinglish | 88 | 88/88 | 67/67 | 67 | 0/88 | 3/3 | 88/88 | 10/88
language / hi | 69 | 69/69 | 45/45 | 45 | 0/69 | 2/2 | 69/69 | 14/69
reason / FUTURE_DELIVERY_REQUESTED | 47 | 47/47 | 47/47 | 47 | 0/47 | unavailable | 47/47 | 0/47
reason / ADDRESS_ISSUE | 70 | 70/70 | 61/61 | 61 | 0/70 | 6/6 | 70/70 | 9/70
reason / COD_NOT_READY | 37 | 37/37 | 31/31 | 31 | 0/37 | unavailable | 37/37 | 6/37
reason / CUSTOMER_NOT_REACHABLE | 101 | 101/101 | 59/59 | 59 | 0/101 | 9/9 | 101/101 | 12/101
reason / CUSTOMER_REFUSED | 45 | 45/45 | 26/26 | 26 | 0/45 | unavailable | 45/45 | 11/45
edge / reattempt | 97 | 97/97 | 97/97 | 97 | 0/97 | unavailable | 97/97 | 0/97
edge / opt_out | 15 | 15/15 | 15/15 | 15 | 0/15 | 15/15 | 15/15 | 0/15
edge / prepaid | 31 | 31/31 | 31/31 | 31 | 0/31 | unavailable | 31/31 | 0/31
edge / redirect | 18 | 18/18 | unavailable | 0 | 0/18 | unavailable | 18/18 | 0/18
edge / close_politely | 20 | 20/20 | unavailable | 0 | 0/20 | unavailable | 20/20 | 0/20
edge / invalid-pin | 11 | 11/11 | 11/11 | 11 | 0/11 | unavailable | 11/11 | 0/11
edge / no_reply | 21 | 21/21 | unavailable | 0 | 0/21 | unavailable | 21/21 | 21/21
edge / rto | 26 | 26/26 | 26/26 | 26 | 0/26 | unavailable | 26/26 | 0/26
edge / no_promise | 17 | 17/17 | unavailable | 0 | 0/17 | unavailable | 17/17 | 17/17
edge / address_update | 44 | 44/44 | 44/44 | 44 | 0/44 | unavailable | 44/44 | 0/44

## Evidence

- 1382 fixture requests, 0 client retries, 224 matching plans, 224 mutation attempts, 224 independent effects and 224 verified ledger joins. 0 extra effects across 0 cases. Authorization including STOP 224/224.
- Intent unavailable, normalized entity fields 414/414. The pilot supplies final outcomes only. Script checks cannot measure fluency or politeness. Native review pending.
- 0 canary hits across 900 inspected log, redacted message and masking or prompt collections. 0 promise flags. Scope limited to seeded strings and vocabulary.
- Nearest-rank p50 / p95 for turns 65 / 228 ms (n=499), dispatch to verification 20 / 34 ms (n=224), start to resolved reply 293 / 345 ms (n=154). Local wall time, simulated carrier clock and zero-delay reminders.
- Local rules used zero model tokens. Incremental model and chat charges were USD 0. Verified resolutions 154. No hosting allocation or final delivery observations. Fully loaded cost per case, per resolution, per rescue and incremental RTO savings are unknown.

## Failure analysis

No failed cases recorded among completed rows.

## Reference action and observed effect or no-write state

- reattempt -> reattempt · 97
- opt_out -> opt-out · 15
- prepaid -> payment-mode · 31
- redirect -> COLLECTING_INFORMATION · 18
- close_politely -> CLOSED · 20
- address_update -> address · 55
- no_reply -> NO_RESPONSE · 21
- rto -> rto · 26
- no_promise -> HUMAN_REVIEW · 17

See [evaluation methodology](evaluation.md) for eligibility, labeling and reproduction.

## Independent checks

A second invocation filtered to the held-out split matched 98/98 and verified 84 independent fixture effects. These are repeated rows from the pilot. The split has 14 of the 15 opt-outs and only one review case. Avoid subgroup extrapolation. A separate synthetic suite matched 12/12 outcomes, 18/18 annotated turn intent sets, 12/12 entity fields and 8/8 effects. See [aggregate evidence](evaluation-results.json) for run identifiers and denominators.

The pilot includes 97 reattempts, 55 address corrections (11 with rejected-pin labels), 31 prepaid requests, 26 returns and 15 opt-outs. The other 76 correctly avoided writes. The 154 verified terminal resolutions exclude address-only collections and opt-outs. They include returns. No delivered shipments were observed in this replay.

## Ingestion load

Windows, Bun 1.4.0, PostgreSQL 19 on loopback, two concurrent tenants. Each pass scans 40 logical pages. Each tenant retried an interrupted page, exercised seeded 503s and accelerated carrier cooldowns, and re-synced once. Throughput divides 4,000 logical row visits by elapsed seconds per tenant. Latency samples are scan job attempts, including partial attempts. RSS is process-wide sampled after each attempt.

Source | Cases first / second | Rows/s | Attempts | p50 / p95 ms | Due lag s | Peak sampled MiB | Job retries | 503s
---|---:|---:|---:|---:|---:|---:|---:|---:
synthetic | 2000 / 2000 | 184.8 | 8 | 1799 / 5789 | 21.50 | 79 | 6 | 4
pilot | 2000 / 2000 | 184.7 | 8 | 1817 / 5626 | 21.56 | 80 | 6 | 4

No quarantines, dead jobs or expired leases. Each tenant had 2,000 enrichment jobs queued at measurement. This is an ingestion-only test with virtual quota time. It cannot estimate live contact throughput. The separate HTTP restart test observed one committed effect after response loss. The transient 5xx case made two POST attempts with a single committed effect.

## Next checks by severity

First verify external worker and evaluator routing and resolve the pending dependency review. Then collect new blinded transcripts with corrections, conflicting dates and uncommon language changes. Review native-language quality before estimating field accuracy or business impact.
