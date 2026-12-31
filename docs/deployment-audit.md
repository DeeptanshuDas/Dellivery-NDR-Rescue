# Deployment audit · 28 December 2026

This table records the initial audit. See the [29 December release decision](production-readiness.md) for the migration, corrected deployment and live verification results.

Reviewed all six phases, repository instructions, Turborepo 2.11.17 and Next.js 16.3.8 guides, manifests, Prisma contract and migrations, worker and HTTP entry points, portal proxy, evaluator routes, dataset loaders, carrier client, existing reports and Vercel build and runtime logs. The original two services, binding, route order and schema remain intact.

| Priority | Finding | Resolution and evidence |
| --- | --- | --- |
| P0 | Production commit a983bec builds successfully but the backend exits during module loading. | Vercel logged `TypeError: __require is not a function` at backend index.js 3518:22 under Node 26. The old local dist/index.js reproduced the same line under Node 24. Bun injected import.meta.require in the worker bundle. Build now emits only the Node Hono entry at this path. A Node build assertion and two independent imports pass. **Remote retest required.** |
| P0 | A web-only success hid broken health, portal and API paths. | [Read-only production checks](../reports/vercel-smoke-20261228T141850Z.json) returned 200 for the homepage and 500 for all four backend probes. The release smoke CLI rejects HTML responses and records independent health results. |
| P0 | Production database reachability, schema, credentials and worker are unknown. | Verified four migrations on isolated PostgreSQL 19, including a separate legacy upgrade. The local .env points to loopback and refused connection. No external migration or secret changes. Check the production provider before release. |
| P1 | The project lacks an explicit production WEB_ORIGIN and DEMO_CHAT_ENABLED. | Added a validated platform-hostname fallback and preview isolation tests. Configure the canonical origin explicitly for CLI use. Customer simulator remains opt-in. |
| P1 | Worker cannot run inside a short-lived HTTP invocation. | Retained the standalone executor and added a bounded manual command. Readiness checks worker freshness when enabled. The existing Hobby plan cannot provide the required cron frequency. |
| P1 | Evaluator HTTP limits were process-local. | PostgreSQL reservations enforce 600 evaluation requests per minute globally and 60 turns per known conversation. The separate TMS limiter caps requests at 30 per key. Tests cover two clients sharing reservations and tenant isolation. |
| P1 | Hosted showcase stopped before prepaid verification. | Saved trace contains five independently verified actions. Prepaid had zero dispatches and a dead job after five network failures. A prior throttle reason obscured the final failure. Future exhausted actions now record the terminal cause. Fresh hosted checks blocked by DNS. |
| P1 | Service builds and cached Next output could be confused. | Root build runs contract generation and both service tasks. Web output includes .next excluding cache and dev files. Both public aggregate reports are cache inputs. Build-time secrets remain outside Turbo. |
| P2 | No direct invitation-scoped way to enter a sandbox conversation from the dashboard. | Added a staff-only action, event identity check and two-minute single-use customer grant. Added public aggregate evidence, worker status, expanded counts and bounded SSE. |
| P2 | Production setup depended on local test scripts. | Added separate pilot-only, sync-only and combined initialization paths, keeping historical credentials disabled. Added public URL support to the existing PowerShell runner. |
| P3 | Stale walkthrough and toolchain assumptions. | Documented Windows commands, separate worker responsibilities, Vercel settings, measured results and release gates. |

## Reproduce the original production defect safely

Compare the existing deployment's build log with the local backend package script. The old root gate imported dist/server.mjs while the platform packaged dist/index.js. The corrected build runs `node check-handler.mjs` inside the backend workspace. Run `bun run test:production` against a migrated loopback test database for the PostgreSQL check. Preserve [the existing verification evidence](sandbox-verification.md) and inspect the first new deployment's runtime logs before any carrier write.

## Security review

Staff access still uses one-time grants, tenant-scoped HttpOnly cookies, exact origins and the custom JSON header. Evaluator conversation IDs are sensitive bearer capabilities. Model extraction receives masked inputs and deterministic policies constrain execution. The local scanner checks tracked and untracked release files, Git history, lock integrity and browser bundles. No candidate secrets were flagged. Registry advisory coverage remains blocked. No external service, access token, domain, source-control push or deployment was created by this work.
