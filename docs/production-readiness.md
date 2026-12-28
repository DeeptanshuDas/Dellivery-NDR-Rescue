# Release decision · 28 December 2026

**BLOCKED for a live submission.** The corrected local production build passes. The public deployment still serves commit `a983bec`. Vercel marked its build ready, but the API fails before reaching Hono. No deployment, project configuration change, production migration, push or external provisioning was performed during this check.

## Observed production behavior

The Vercel connector confirmed the project and production domain [dellivery-ndr-rescue-sandy-one.vercel.app](https://dellivery-ndr-rescue-sandy-one.vercel.app). Read-only checks were repeated. The [timestamped report](../reports/vercel-smoke-20261228T141850Z.json) records the existing deployment only.

| Route | Observed | Verdict |
| --- | --- | --- |
| / | 200 with DeliveryRescue HTML | PASS |
| /health/live | 500 FUNCTION_INVOCATION_FAILED | FAIL |
| /health/ready | 500 FUNCTION_INVOCATION_FAILED | FAIL |
| /api/portal/status | 500 FUNCTION_INVOCATION_FAILED | FAIL |
| /api/ndr without credentials | 500 instead of 401 JSON | FAIL |
| Remote evaluator conversations and mutations | Withheld after failed health checks | SKIPPED |

The [audit](deployment-audit.md) describes the reproduced Node/Bun bundle mismatch. The repository fix targets the exact output that failed. Vercel's Node 26 runtime still needs verification after an authorized rollout. The CLI was unavailable locally. The production-equivalent check used actual Next and Node service builds plus a loopback router.

## Measured local results

These are the latest successful checks across 27–28 December, using Bun 1.4.0, Node 24.18.0, isolated PostgreSQL 19 and Chrome on Windows. The test database is separate from the connection in the private .env. Early database checks lost their process-local PostgreSQL server. Re-running each suite with the test server in the same command resolved the connection failures.

| Gate | Evidence | Verdict |
| --- | --- | --- |
| Frozen install, Prisma contract emission and initialization | 527 installs checked, client and contract loaded, four migrations on a fresh test DB | PASS |
| Legacy upgrade | 1 test, preservation and recovery | PASS |
| Type checks and lint | Root TypeScript, Prettier, web and UI workspaces | PASS |
| Production build | Both Turbo tasks succeeded uncached, subsequent backend rebuild passed. Separate Bun worker bundle also built. | PASS |
| Node HTTP artifact | Two cold imports of dist/index.js, PostgreSQL readiness, authorization and validation responses | PASS |
| Unit / integration / fault injection | 14 / 25 / 18 passed | PASS |
| Workflow / crash recovery | 18 / 13 passed including lost acknowledgement and restarts | PASS |
| Browser | 27 passed in 1.5 minutes on the final run, including mobile, simulator permissions, four languages, STOP and takeover | PASS |
| Local smoke CLI | Homepage, liveness, readiness and portal status passed. Hosted writes skipped. | PASS |
| Historical import | Both passes produced 2,000 cases and 2,000 normalization events, zero carrier jobs or actions. 300 conversation samples validated. | PASS |
| Benchmark | 300/300 known outcomes, 224/224 verified fixture writes, 15/15 STOP, 414/414 checked fields, zero duplicate effects, promise or leak flags. Synthetic smoke 12/12. | PASS |
| Load test | Two scans each of 2,000 pilot and synthetic events, retaining 2,000 per source. Pilot 109.3 and synthetic 130.0 rows/s. Zero dead, expired or quarantined jobs. Each left 2,000 enrichment jobs queued in the isolated test. | PASS |
| Local security scan | No candidate secrets or unpinned packages flagged in the checkout, history and 13 browser JS bundles | PASS |
| npm advisory check | Registry DNS resolution failed | BLOCKED |
| Current hosted TMS | DNS resolution failed, authenticated sync exhausted 5 network attempts before obtaining a page | BLOCKED |
| Production DB, worker, secrets and external model | Unverified, local default database refused connection. Remote variable names were inspected without decrypting values. | INCONCLUSIVE |

The count across unit, integration, fault, workflow, recovery, upgrade and browser suites is **116 passed**. Replay, load and smoke checks are separate. The pilot run identifier was `38bcc8de-3ad2-4a58-8aef-176f341e2671`. Public breakdowns come from the versioned [aggregate](evaluation-results.json). The run used deterministic rules and a fixture carrier. No paid model quality or delivery lift is inferred.

## Hosted evidence and release gates

[Saved hosted run](sandbox-verification.md), 27 December: two feed scans of 2,000 rows. Five scenarios passed with a single new event each, four multilingual reattempts and one address update. Prepaid remained inconclusive. Five scenarios were skipped. The private ledger was inspected read-only. The prepaid job exhausted five network failures and reached review with zero dispatch attempts. The English lost response reconciled to one verified effect. No new carrier write was attempted in this readiness pass.

Before announcing a public demo, confirm the database, stable credentials and worker on the intended environment. Apply the local changes through an authorized release, run both [smoke commands](vercel-deployment.md#after-an-authorized-release), check the portal timeline, and resolve the previous prepaid review with carrier evidence. Rerun the registry audit from a networked environment. Keep [limitations](known-limitations.md) visible until each item has evidence.

## Change inventory

The first implementation is now in repository commit `a983bec`. It added the status component, initialization and smoke scripts, browser and integration readiness tests and Node artifact test. It changed backend runtime, orchestration, routing, portal, workflow processing, database throttling, metric contracts, Next pages and styles, pilot import, PowerShell runner, manifests and the environment template.

The follow-up corrects backend packaging, tests the production entry in CI, updates Turbo cache inputs, scopes smoke selection, validates platform origins and adds the Node guard, release documentation and timestamped production evidence. The six phases, migrations and vercel.json are preserved. See [traceability](requirement-traceability.md) for implementation locations.
