# Phase 5 verification record

## A · Audit

27 December 2026 UTC. Base 48f073e0f450e7177fa3b8ef1f13fd32366bbd93 plus existing uncommitted Phase 1–4 changes. Windows x64, Node 24.18.0, Bun 1.4.0, Prisma 8.0.1. Seed 20261227. Local deterministic tests only. Initial bun run pilot:profile, lint, typecheck, test (11), build and build:web exited 0 from 10:29:20 to 10:30:16. Existing Phase 2 replay lacked independent committed bodies, durable result files and defensible split. Existing HTTP eval test used in-process requests. Worker heartbeat existed but readiness only checked tenant binding. Data, local runtime and private logs stay ignored.

## B · Harness

Version 1 validated all 300 rows and 12 synthetic cases. Fixed initial missing report parent (both evaluation commands exited 1 before processing cases). On 10:37:59–10:38:51 UTC the smoke, pilot, report and original pilot:replay commands exited 0. Pilot labels had been used in earlier phases. All 98 held-out rows are regression evidence only.

## C · Reliability

Both local stress feeds retained 2,000 distinct cases on re-sync (10:36:44–10:37:06). Baseline upgrade and migration, integration, faults, workflow, crash and browser suites passed by 10:40:08. Replaced the in-process hook test with actual loopback HTTP and added language and concurrent retry coverage. An expanded browser run failed one payment proposal after a new XSS test used the same case. Separated those fixtures.

## D · Security

Added session throttles, origin checks, CSP, masking and manual support tests. STOP now supersedes conflicting client IDs and cancels unstarted writes. Local secret and lock checks found no flags. Bun audit could not resolve the registry. Clean frozen installation failed at temporary directory access.

## E · Diagnostics

Tested expired heartbeat and recovery, persisted attempt and reconciliation trace, safe metrics and one committed effect after a lost response. No remote exporter. Initial expanded integration suite passed 23/23 at 11:03:48.

## F · Local release checks

PostgreSQL 19.0 ran only on loopback. Temporary test clusters used ports 56557 and 56558, database rescue5_test, max_connections 80 and shared_buffers 64 MB. PostgreSQL and clients ran in the same Windows command session because sessions isolate loopback. Both clusters shut down. No production data changes, reset, new migration, deployment, push, hosting changes, outbound messages or external provisioning.

The local baseline exercised all four migration files in order (foundation, conversations, durable_workflows, chat_ops). The upgrade test applied the Phase 2 snapshot, seeded a case and abandoned action, then applied the remaining migrations and backfill. The case survived and the uncertain action went to review with its key preserved. Re-running bun run db:migrate exited 0. bun run db:generate exited 0 and file hashes were unchanged. Contract storage hash starts 4ced3105. The older Prisma optional skills notice was informational.

### Commands and results

All times below are UTC on 2026-12-27. Failed development attempts and repeated runs are excluded from the unique test total. Each command in this table exited 0. No test in these suites failed or was skipped in the final run.

| Exact command | UTC | Pass | Fail | Skip |
|---|---|---:|---:|---:|
| bun run test:upgrade | 10:36:43–10:37:14 | 1 | 0 | 0 |
| bun run test | 11:07:49–11:07:50 | 13 | 0 | 0 |
| bun run test:integration | 11:03:20–11:03:48 | 23 | 0 | 0 |
| bun run test:faults | 11:03:48–11:03:58 | 18 | 0 | 0 |
| bun run test:workflows | 11:03:58–11:04:09 | 18 | 0 | 0 |
| bun run test:crash | 11:04:09–11:04:46 | 13 | 0 | 0 |
| bun run test:e2e | 11:03:40–11:05:24 | 26 | 0 | 0 |
| **Unique tests** | | **112** | **0** | **0** |

- bun run lint, bun run typecheck, bun run build, bun run --cwd apps/web lint and bun run --cwd apps/web check-types exited 0. Backend build included an uncached pass at 11:04:12. bun run build:web exited 0 at 11:03:40 and served the 26 Chrome journeys. The new production CSP initially caused a web lint warning. Declared NODE_ENV in the build task. git diff --check exited 0.
- bun run eval:profile and bun run eval:validate exited 0. bun run eval:load exited 0. See [throughput and coverage](evaluation-results.md). The load run injected four 503s per feed and measured six job retries each. The 31st permit, retry cooldown and concurrent workers are separately covered by faults/client and workflows/worker.
- bun run eval:smoke, bun run eval:run and bun run eval:report exited 0 from 11:06:01 to 11:06:25. bun run eval:run --mode deterministic --split held-out exited 0 with 98/98 and 84 effects. bun run eval:run --resume c2ba5a3e-83b1-48e1-8180-075445794f79 exited 0 without changing the row file hash. The negative control with --seed 1 and the same --resume UUID exited 1 as required.
- bun run security:scan inspected 252 working files, 100 reachable blobs from two commits, 687 lock entries and 12 browser JS bundles. Zero unpinned registry entries and zero signature flags. bun audit and bun audit --audit-level high exited 1 with DNSResolveFailed. No advisory clearance. A fresh isolated bun install --frozen-lockfile exited 1 with EBADF accessing the temporary directory, including retries with alternate temporary and cache locations. bun install --dry-run --frozen-lockfile exited 0. Clean installation remains unverified.

## G · Acceptance matrix

| Gate | Status | Owner, direct proof and remaining limit |
|---|---|---|
| M1 | PASS | docs/discovery.md and data-profile.md, validated against local brief, kickoff and JSONL. Baselines remain stakeholder estimates. |
| M2 | PASS locally | tms-client and database limiter, faults/client, integration/ingest, crash/provider. Live recheck NOT RUN. |
| M3 | PASS locally | agent, conversation orchestration and integration/diagnostics. 499 pilot turns. Human language review NOT RUN. |
| M4 | PASS locally | execution, resolution and crash/restart. Lost response gave 1 POST and 1 effect. Transient failure gave 2 POSTs and 1 effect. Combined address and schedule gave 2 POSTs and 2 distinct effects. |
| M5 | PASS locally | portal, apps/web and e2e. One operator update sample took 927 ms. Hosted worker and SSE BLOCKED. |
| M6 | PASS locally | security.md, safety5, eval, extraction, privacy and takeover. 15/15 STOP, 0 wrong effects, 0 duplicates, 0 detected pilot leaks. Advisory review BLOCKED. |
| G1 | PASS locally | packages/evaluation, 300/300 retrospective and 12/12 synthetic. Provider costs and final rescue denominator unavailable. |
| G2 | FAIL for full brand configuration | Global prepaid policy and language fallback only. No separate brand registry. |
| Bonus | PASS for serviceability and native script tests | tests/unit/planner, tests/e2e/chat. Voice NOT RUN and outside scope. |
| Engineering | BLOCKED | Local checks passed. Clean install, advisory review, hosted CI and external runtime evidence outstanding. |

Private evidence is under data/reports. The final pilot directory is evaluation/c2ba5a3e-83b1-48e1-8180-075445794f79 with meta.json, rows.json, summary.json and report.md. The synthetic run is bdc14a4a-43e7-41a7-8a76-9d43fc1f70ba. The filtered run is 62aae732-9223-4d19-9f55-cc388e4990af. See load5.json, baseline5.txt, verify5.txt, verify5web.txt, final5.txt, resume5.txt and finish5.txt. Only [aggregate JSON](evaluation-results.json) and [sanitized results](evaluation-results.md) are intended for submission.

### Phase 5 file inventory

- Root package.json, turbo.json, .env.example, README.md and .github/workflows/{ci,manual-evaluation}.yml.
- apps/backend/src/{app,channels,config,diagnostics,index,metrics}.ts, execution/execution.ts, ingestion/ingestion.ts, orchestration/conversation.ts, portal/{commands,events,routes,session}.ts and routes/{conversations,workflows}.ts.
- apps/web/next.config.js (application CSP headers), packages/agent/src/model-provider.ts and packages/tms-client/src/index.ts.
- packages/evaluation/src/{cli,load-test,replay}.ts, annotations/schema.ts, dataset/{loader,normalize,split}.ts, runner/{fixture-factory,replay-driver,scenario-runner}.ts, assertions/{actions,language,outcomes,safety}.ts, metrics/{aggregate,cost}.ts and report/{json,markdown}.ts.
- scripts/{profile-pilot,release-scan,live-conversations}.ts, tests/fake.ts, tests/unit/evaluation.test.ts, tests/integration/{diagnostics,eval,safety5}.test.ts and tests/e2e/privacy.spec.ts.
- docs/{discovery,evaluation,evaluation-results,phase-5-status,release-readiness,security,submission-readiness,runbook}.md and docs/evaluation-results.json.

Disposition **NOT READY · EXTERNAL UNVERIFIED**. Prior sandbox evidence is identified separately in [evaluation](evaluation.md). Neither paid models nor live sandbox fixtures nor the deployed site were exercised in this phase. See [submission](submission-readiness.md) for the demo, role-play and first-week plan.
