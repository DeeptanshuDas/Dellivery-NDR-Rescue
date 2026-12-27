# Delivery Rescue | Phase 5

[Submission and demo](docs/submission-readiness.md) · [Measured results](docs/evaluation-results.md) · [Verification record](docs/phase-5-status.md) · [Security](docs/security.md) · [Release handoff](docs/release-readiness.md)

Local regression passed with deterministic fixtures. External release remains blocked. On a migrated loopback test database, run `bun run eval:smoke`. With the private pilot JSONL files available, run `bun run eval:profile`, `bun run eval:validate`, `bun run eval:run` and `bun run eval:report`. See [evaluation](docs/evaluation.md) for methodology and limits.

## Phase 4 walkthrough

Start with the [customer and operations walkthrough](docs/phase-4-demo.md), [browser API](docs/phase-4-api.md), [metric definitions](docs/metrics.md) and [verification record](docs/phase-4-status.md). The synthetic demo and browser tests use a dedicated loopback database.

Read the [durable worker runbook](docs/phase-3-runbook.md) for the PostgreSQL upgrade, forced-kill demos and recovery commands. [Release evidence](docs/phase-3-status.md) distinguishes the local provider from the live sandbox.

The backend ingests failed-delivery events, opens an eligible conversation on request and verifies customer-authorized changes through the Phase 1 execution ledger. Webhooks and polls cannot authorize writes. See [conversation design](docs/conversation-design.md), [sandbox evidence](docs/api-contract.md), [evaluation and API examples](docs/evaluation.md) and [verification results](docs/phase-2-status.md).

## Windows setup

Use Bun 1.4.0, Node 24 and an empty PostgreSQL 18+ database. Preserve any existing database volume. Use a separate cluster for this contract. PostgreSQL 19 was tested locally. From the project root in PowerShell run the following with an account allowed to create a disposable database. Substitute your local role and port.

```powershell
bun --version
node --version
bun install --frozen-lockfile
createdb -h 127.0.0.1 -U postgres rescue_test
$env:DATABASE_URL = 'postgresql://USER:PASSWORD@127.0.0.1:5432/rescue_test'
bun run db:generate
bun run db:deploy
bun run lint
bun run typecheck
bun run test
bun run test:integration
bun run test:faults
bun run build
```

Set DATABASE_URL privately with actual credentials. Tests require a loopback database ending in _test and create unique synthetic tenant rows. No reset or cleanup of other tenants runs. CI uses a disposable PostgreSQL 18 service. Both db:migrate and db:deploy apply checked-in migrations via Prisma 8 db migrate. Use db:generate for contract emit. The schema, runtime types and migration graph live in packages/database. See [Prisma ORM 8](https://www.prisma.io/blog/prisma-orm-8). Repositories use parameterized pg SQL for transactional locks, claims and audit updates.

## Start the API

Use a separate empty development DB. Fill .env.example values in your private root .env without overwriting existing settings. Explicit process variables take precedence. Set DATABASE_URL in the shell for the Prisma CLI. Use a new UUID for TENANT_ID and independent random 32-byte hex values for OPS_TOKEN, WEBHOOK_TOKEN and MASTER_KEY. The master secret must match across replicas. Use an inert placeholder TMS_API_KEY with WORKER_ENABLED=false for offline health checks. Keep ENABLE_LIVE_SANDBOX_TESTS and ENABLE_EVAL_HOOKS false. Set LOG_LEVEL to info, error or silent.

```powershell
bun run db:deploy
bun run dev
```

In a second terminal with OPS_TOKEN supplied privately, try the following.

```powershell
curl.exe -s http://127.0.0.1:3001/health/live
curl.exe -s http://127.0.0.1:3001/health/ready
$headers = @{Authorization = "Bearer $env:OPS_TOKEN"}
Invoke-RestMethod -Headers $headers -Uri 'http://127.0.0.1:3001/api/ndr?status=open&limit=10'
Invoke-RestMethod -Headers $headers -Method Post -Uri 'http://127.0.0.1:3001/api/ndr/sync'
```

The sync returns a run ID. GET /api/sync-runs/{id} shows progress. With workers disabled the run stays queued. GET /api/ndr/{id} and GET /api/shipments/{awb}/timeline require the same ops token. List endpoints accept page and limit, with reason and status on the NDR list. POST /api/webhooks/tms/{opaqueToken} is reserved for HTTPS callbacks through a controlled proxy. No registration or provisioning runs at startup.

Enable workers for scheduled polling, inbox reminders and autonomous turn recovery only with an authorized sandbox key. One ops tenant per process. Isolated evaluator sessions resolve the supplied credential separately. The TMS origin is fixed. The shared budget is at most 30 attempts in 60 seconds per API key. WORKER_LEASE_MS must exceed twice TMS_REQUEST_TIMEOUT_MS. See .env.example for poll cadence, page size, attempt cap and default port. If startup fails, check the settings, database grants, version and migration state. See [operations](docs/runbook.md) for safety limits and recovery.

## Chat and model configuration

Apply all four checked-in migrations and the backfill with `bun run db:deploy` before starting. The contract adds seven conversation tables and preserves existing cases. Keep MASTER_KEY stable. ENABLE_EVAL_HOOKS defaults to false. To run the evaluator, explicitly enable it on a sandbox-only instance. Use POST /api/eval/conversations followed by POST /api/eval/conversations/{id}/messages. The start request must contain its own TMS key. For the synthetic live smoke, follow [the separate opt-in procedure](docs/evaluation.md).

With the ops Bearer token, POST /api/conversations with an awb, POST /api/conversations/{id}/messages with text, or GET the same path for redacted history. POST /api/conversations/{id}/claim and /resume are restricted to web conversations owned by the configured tenant. Web messages are stored locally. No WhatsApp delivery runs.

For OpenRouter use `AI_PROVIDER=openrouter`, `AI_MODEL=openai/gpt-4.1-mini` and a private `OPENROUTER_API_KEY` or `AI_API_KEY`. The model receives the Phase 2 allowlisted input. Local rules retain control of confirmation and execution.

AI_PROVIDER=local uses deterministic multilingual extraction and local templates. To use the optional schema-constrained provider, set AI_PROVIDER=openai, AI_MODEL=gpt-4.1-mini and supply AI_API_KEY privately. Defaults are AI_TIMEOUT_MS=15000 per attempt, AI_MAX_ATTEMPTS=2, AI_MAX_INPUT_CHARS=12000, CONVERSATION_TURN_TIMEOUT_MS=60000 and REMINDER_DELAY_MINUTES=120. Keep ALLOW_PREPAID=false unless the deployment is explicitly authorized for every brand it serves. This is a deployment policy, not a per-brand policy registry.

## Repository map

```text
apps/backend/src/       app, config, boot, ingestion, execution, metrics
packages/agent/src/     language, safety, optional AI SDK adapter, planning and replies
packages/evaluation/    offline labelled replay
packages/contracts/src/ Zod wire, extraction and action validators
packages/database/      Prisma 8 contract, generated files, migrations, queue and limiter
packages/tms-client/    injected HTTP transport, endpoint methods and scans
scripts/                profile-pilot.ts and guarded sandbox-fixture.ts
tests/                  unit, integration, faults, fake provider
docs/                   discovery, data profile, contract, runbook, status
.github/workflows/      ci.yml
```

Build the customer chat and operations console separately with `bun run build:web`. For offline profiling place only the two UTF-8 JSONL files in ignored data/pilot and run `bun run pilot:profile data/pilot`. Never import this data as live requests. See [discovery](docs/discovery.md), [aggregate profile](docs/data-profile.md) and [gate results](docs/phase-1-status.md).
Run `bun run pilot:replay` against a disposable test database to exercise all 300 labelled conversations. Live sandbox verification is documented separately.
