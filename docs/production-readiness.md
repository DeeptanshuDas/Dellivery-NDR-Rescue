# Release check, 31 December 2026

**Hosted demo blocked on Vercel access.** The v5ms homepage and liveness endpoint return 200, the practice route returns 404 and readiness and portal status return 503. The connected team no longer lists the previous project. Its sandy-one alias returned 404. The [walkthrough](demo-walkthrough.md) includes local practice. All 30 local browser tests passed against the simulated carrier.

## Historical hosted checks

The table below describes the [previous release](../reports/vercel-smoke-20261230T185525Z.json) on deployment `dpl_DvGeXFvRVGAy4FsUf9Ww7JjXNXBn`. Recheck the [worker](vercel-deployment.md#continuous-worker) and repeat the release checks on the intended project before presenting live.

| Check | Observed result |
| --- | --- |
| Public pages and backend | HTTP 200 on the homepage, /ops, liveness, readiness and portal status during attended processing. /api/ndr returned 401 without credentials. |
| Database | Supabase PostgreSQL 17.12 connected. The [29 December verification](../reports/vercel-smoke-20261229T063743Z.json) covers four migrations, nine portal triggers and row-level security on all 23 tables. Raw Prisma verification flags those protections. The complete difference matched the separately reproduced protected schema. |
| Worker and feed | A stale worker resumed. The open sync committed 40 pages and read 1,990 records. Three transient retries resumed from committed progress after deployment. |
| Operator console | The API reported 1,990 cases, one eligible and 1,989 excluded at the time of the check. The queue included 51 unassigned English later-delivery cases. Case 0011 was in human review with ten timeline entries and no carrier action. The one-use invitation worked and reuse returned 401. |
| Evaluator | Both production POST routes accepted valid requests and rejected invalid input. English, Hindi, Hinglish and Tamil each produced one verified booking. Replaying each original confirmation key preserved the same single new event. |
| Verification scope | The [isolated live matrix](../reports/live-sandbox-20261229T061658Z.json) tested 11 scenarios with nine changes on 29 December. The four public bookings are a separate run. The earlier 300-example pilot used a fixture carrier. |
| Build and tests | Vercel built both services with the shared Bun install. Local web build, Node backend, two cold imports, lint, type checking and 27 integration tests passed. The release scan found zero candidate secrets or unpinned dependencies. |
| Browser | The earlier local Chrome suite passed 27 tests and the two-test Windows rehearsal passed. The hosted Chrome attempt reported ERR_NETWORK_ACCESS_DENIED. Live portal checks used actual HTTP requests. |

The worker heartbeat expires after 120 seconds without polling. A stale worker causes readiness to return 503. Leave the presenter running during the demo or use a supervised worker for continuous operation. No new persistent service was provisioned. The dedicated evaluator routes are enabled in Production. Turn them off after judging and redeploy. The registry advisory check remains unverified.

The successful sync describes a paginated scan that resumed earlier work. It cannot establish that every carrier shipment was unchanged during pagination. Check current eligibility before taking action. Booking confirmation and payment-link creation do not prove delivery or settlement.

## Earlier checks on 27–28 December

The [28 December rehearsal](../reports/demo-rehearsal-20261228.json) passed 11 of 11 scenarios with nine simulated carrier events, including recovery of the lost English acknowledgement. Takeover and silence produced zero events. A separate Chrome practice run used the current clock and the real local PostgreSQL database. It opened the single-use operator invitation, selected the masked shipment ending 1010, opened chat, confirmed a booking and checked for exactly one simulated reattempt. The dedicated live attempt stopped at DNS lookup before any carrier writes.

These are the latest successful checks across 27–28 December, using Bun 1.4.0, Node 24.18.0, isolated PostgreSQL 19 and Chrome on Windows. The test database is separate from the connection in the private .env. Early database checks lost their process-local PostgreSQL server. Re-running each suite with the test server in the same command resolved the connection failures.

| Gate | Evidence | Verdict |
| --- | --- | --- |
| Frozen install, Prisma contract emission and initialization | 527 installs checked, client and contract loaded, four migrations on a fresh test DB | PASS |
| Legacy upgrade | 1 test, preservation and recovery | PASS |
| Type checks and lint | Root TypeScript, Prettier, web and UI workspaces | PASS |
| Production build | Both Turbo tasks succeeded uncached, subsequent backend rebuild passed. Separate Bun worker bundle also built. | PASS |
| Node HTTP artifact | Two cold imports of dist/index.js, PostgreSQL readiness, authorization and validation responses | PASS |
| Unit / integration / fault injection | 17 / 25 / 18 passed | PASS |
| Workflow / crash recovery | 18 / 13 passed including lost acknowledgement and restarts | PASS |
| Browser | 27 passed in 1.5 minutes on the final run, including mobile, simulator permissions, four languages, STOP and takeover | PASS |
| Local smoke CLI | Homepage, liveness, readiness and portal status passed. Hosted writes skipped. | PASS |
| Historical import | Both passes produced 2,000 cases and 2,000 normalization events, zero carrier jobs or actions. 300 conversation samples validated. | PASS |
| Benchmark | 300/300 known outcomes, 224/224 verified fixture writes, 15/15 STOP, 414/414 checked fields, zero duplicate effects, promise or leak flags. Synthetic smoke 12/12. | PASS |
| Load test | Two scans each of 2,000 pilot and synthetic events, retaining 2,000 per source. Pilot 109.3 and synthetic 130.0 rows/s. Zero dead, expired or quarantined jobs. Each left 2,000 enrichment jobs queued in the isolated test. | PASS |
| Local security scan | No candidate secrets or unpinned packages flagged in the checkout, history and 13 browser JS bundles | PASS |
| npm advisory check | Registry DNS resolution failed | BLOCKED |
| Initial local TMS attempt | DNS resolution failed, authenticated sync exhausted 5 network attempts before obtaining a page | BLOCKED |
| Before migration | Supabase reports a missing relation. Worker and external model unverified. | BLOCKED |

The count across unit, integration, fault, workflow, recovery, upgrade and browser suites is **119 passed**. Replay, load and smoke checks are separate. The pilot run identifier was `38bcc8de-3ad2-4a58-8aef-176f341e2671`. Public breakdowns come from the versioned [aggregate](evaluation-results.json). The run used deterministic rules and a fixture carrier. No paid model quality or delivery lift is inferred.

## Verification history

On 27 December the hosted run stopped after five verified changes with prepaid unresolved. On 29 December the complete [sandbox matrix](sandbox-verification.md) verified prepaid on a different shipment. A throttled address job was cancelled before dispatch and a fresh case passed. A separate production handoff was verified that day.

On 31 December the first two deployment uploads omitted workspace files. Neither replaced the serving alias. The final upload included the lockfile and workspace manifests, restoring one Bun install across both services. The first English smoke attempt ended before consent. Readback showed no booking, and its shipment remained reserved. A fresh English case passed. Hinglish and Tamil responses were recovered by the original confirmation keys after independently checking the carrier ledger. No new confirmation key was issued for either shipment.

## Change inventory

The first implementation is now in repository commit `a983bec`. It added the status component, initialization and smoke scripts, browser and integration readiness tests and Node artifact test. It changed backend runtime, orchestration, routing, portal, workflow processing, database throttling, metric contracts, Next pages and styles, pilot import, PowerShell runner, manifests and the environment template.

The follow-up corrects backend packaging, tests the production entry in CI, updates Turbo cache inputs, scopes smoke selection, validates platform origins and adds the Node guard, release documentation and timestamped production evidence. The six phases, migrations and vercel.json are preserved. See [traceability](requirement-traceability.md) for implementation locations.
