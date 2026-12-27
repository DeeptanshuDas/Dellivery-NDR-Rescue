# Phase 2 verification

## A — Foundation

Used local Bun 1.4.0, Node 24.18, Prisma 8.0.1 and a fresh PostgreSQL 19 cluster on loopback port 56428. Ran initdb -D data/reports/p2db -U tester --pwfile=data/reports/pw -A scram-sha-256 -E UTF8 --locale=C. pg_ctl start failed under Windows restricted tokens. Ran postgres -D data/reports/p2db -p 56428 -h 127.0.0.1 directly and created rescue_test via pg. DATABASE_URL was scoped to this cluster. No reset.

Baseline bun run db:deploy, bun run typecheck, bun run lint, bun run build, bun run test (2), bun run test:integration (7), bun run test:faults (12) passed. bun run pilot:profile data/pilot parsed 2,000 events and 300 labelled samples, zero errors. curl.exe -sS --max-time 15 https://d2fx6o52qv8n2b.cloudfront.net/ and an ignored one-off bun data/reports/probe.ts inspected only synthetic sandbox fixture/read shapes using the shared limiter.

Ran bun run db:generate. Initial plan without --from was refused because there was no db ref. Ran bun run --cwd packages/database prisma migration plan --from 7ed0153e --name conversations. Reviewed 37 additive operations, seven new tables, unique constraints, indexes and scoped foreign keys. bun run db:migrate passed, 2,013 cases counted both before and after. bun test ./tests/integration/scope.test.ts passed (1 test). Reused Job for reminders. bun install --ignore-scripts linked workspaces and installed AI SDK after sandbox temp access failed.

## B — Extraction and privacy

bun test ./tests/unit/extraction.test.ts passed (2 tests, 23 assertions). Fixed a widened tuple in the language test and reran bun run typecheck successfully. AI SDK 7.1.20 and @ai-sdk/openai 4.0.144 are locked. No live AI credential was available. Provider failures and prompt canaries tested with injected models.

## C — Planning

bun test ./tests/unit/planner.test.ts passed (3 tests, 86 assertions), bun run typecheck passed. Default explicit confirmation, exact standalone yes variants only. An opt-in direct command requires the entire normalized schedule instruction. Address updates can be confirmed independently or together with a semicolon-separated delivery request.

## D — Verified execution

An ignored bun data/reports/write-probe.ts used only freshly created synthetic sandbox fixtures, including a second address probe after an unserviceable pin. Original verifier reported UNKNOWN or VERIFY_PENDING because the provider omits keyed timeline evidence. Observed the actual status, event and shipment fields and implemented paired checks. These discovery requests are separate from endpoint acceptance. bun run typecheck and bun test ./tests/faults/actions.test.ts passed (7 tests). bun test ./tests/faults/conversation.test.ts --timeout 15000 passed (3 tests). Composite plans use a separate existing Job and ActionExecution per ordered step.

## E — Evaluation API

bun run typecheck passed after handling a potentially missing Hono parameter. bun test ./tests/integration/eval.test.ts --timeout 15000 passed (1 test, 17 assertions), including flag, credential isolation, concurrent start, expired ID, exact schemas and dropped acknowledgement. The test injected HTTP, with real PostgreSQL. Live smoke tracked separately below.

## F — Safety, replay and final checks

Added one transactional web inbox reminder, silence review, claim/resume, stale-owner checks and durable STOP acknowledgement. bun test ./tests/faults/conversation.test.ts ./tests/integration/operations.test.ts --timeout 20000 passed (11). bun run prettier --write covered backend, new workspaces, tests, scripts and changed manifests.

The first bun scripts/replay.ts run matched 210/300. Nine fake writes had incorrect address fields and 81 cases could not safely consume the recorded confirmation. Corrected landmark parsing from the end of multi-comma addresses, retained address parts during pin correction and separated conversational punctuation from address cues. Added regression tests. A rerun and a final bun run pilot:replay matched 300/300. See [measurements and examples](evaluation.md).

Ran `$env:ENABLE_LIVE_SANDBOX_TESTS='true'; bun scripts/live-conversations.ts --fresh-synthetic-only` twice, including after adding the unique step reference to the schedule note. Both passed all five operations via real loopback HTTP and authenticated TMS sandbox read-back. The script creates fresh fixtures only. Neither run used a paid model. No seeded customer shipments were mutated.

Final checks used a second fresh PostgreSQL 19 database clean_phase2_test on port 56428.

|Command|Result|
|---|---|
|bun install --frozen-lockfile --ignore-scripts|509 installs checked, no changes|
|bun run db:generate|Prisma 8.0.1 storage hash 0d19162f…|
|bun run db:deploy|Both migrations applied, 88 operations|
|bun run db:migrate|Already up to date|
|bun run lint|Pass including formatting and unused symbols|
|bun run typecheck|Pass|
|bun run test|10 passed, 131 assertions|
|bun run test:integration|14 passed, 68 assertions|
|bun run test:faults|18 passed, 91 assertions|
|bun run build|Backend build passed, repeat hit Turbo cache|
|bun run pilot:replay|300 matched, 499 turns|

Total 42 tests passed, 290 assertions, zero failed or skipped. No hosted CI run. Turbo warned about Git ownership during dirty hashing. Git checks used a per-command safe.directory value for this workspace, without changing global trust. Prisma reported an optional skills sync notice. No Prisma major-version change or Turbo configuration change.

## File map

- Root and CI — .env.example, .github/workflows/ci.yml, package.json, tsconfig.json, bun.lock, README.md.
- Backend — apps/backend/README.md, package.json, src/{app,channels,config,execution,index,ingestion}.ts, src/routes/conversations.ts, src/orchestration/{conversation,operations,resolution}.ts.
- Database — packages/database/src/{index,conversations}.ts, src/prisma/contract.{prisma,json,d.ts}, migrations/app/20261225T2044_conversations/{migration.json,migration.ts,ops.json}, migrations/snapshots/0d19162f…/contract.{json,d.ts}.
- Packages — packages/contracts/src/{conversation,index}.ts, packages/tms-client/src/index.ts, packages/agent/package.json and src/{index,model-provider,planner,prompts/v1,replies,understand}.ts, packages/evaluation/package.json and src/replay.ts.
- Verification — scripts/{live-conversations,replay}.ts, tests/fake.ts, tests/unit/{evidence,extraction,planner}.test.ts, tests/integration/{eval,operations,scope}.test.ts and tests/faults/conversation.test.ts.
- Documentation — docs/{api-contract,conversation-design,evaluation,phase-2-status,runbook}.md. The user-supplied prompt remains untouched.

## Boundaries

No live OpenAI call was made because no AI_API_KEY was available. Local rules and bounded templates can request clarification for unsupported wording. The pilot is a development set. Language quality beyond script checks needs independent native-speaker review. Prepaid is disabled by default and requires an explicit authorized deployment policy. The sandbox lacks per-event idempotency key echoes. See [evidence limitations](api-contract.md). Shipment-scoped suppression is the conservative fallback without a stable verified recipient ID.

Stopped at Phase 2. Before production, confirm consent and suppression scope, per-brand permissions, dedupe retention, credential rotation and data retention. Later work includes external channel delivery and acknowledgement recovery, production worker supervision, delivery and cost tracking, and a separate operations UI. No Phase 3 or UI work was started.

A limited local exact-match scan found zero matches in 55 changed or added files for 7,411 distinct pilot identifiers, phone/address values and private environment values of at least eight characters. This complements the synthetic canary tests. Normalized mixed line endings found by git diff --check.
