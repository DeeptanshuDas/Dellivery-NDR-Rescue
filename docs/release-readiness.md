# Release handoff

**NOT READY for external release. External runtime unverified.** Local builds used the installed dependencies. The release owner must confirm the worker, routing, timeout budget, external smoke results, clean installation and vulnerability review. No deployment URL was supplied.

## Local verification on Windows

Use Node 24, Bun 1.4.0, Chrome and PostgreSQL 18 or later. Start with a new, empty loopback database. The migration test requires an empty schema and finishes the four migrations itself. Replace the database role if needed.

```powershell
bun install --frozen-lockfile
createdb -h 127.0.0.1 -U postgres rescue5_test
$env:DATABASE_URL = 'postgresql://postgres@127.0.0.1:5432/rescue5_test'
$env:WEB_ORIGIN = 'http://127.0.0.1:3000'
$env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3001'
$env:ENABLE_EVAL_HOOKS = 'false'
$env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
$env:AI_PROVIDER = 'local'
bun run db:generate
bun run test:upgrade
bun run db:migrate
bun run lint
bun run typecheck
bun run build
bun run --cwd apps/web lint
bun run --cwd apps/web check-types
bun run build:web
bun run test:regression
bun run eval:load
bun run security:scan
bun audit
```

Stop on any nonzero exit. The regression wrapper runs unit, integration, faults, workflows, crash, synthetic evaluation and browser checks. Leave ports 3000 and 3001 free. See [evaluation](evaluation.md) for optional private pilot files. The CI verify job uses disposable PostgreSQL 18. Manual runs are separate, default disabled and restricted to the default branch. No live workflow was dispatched.

## Process ownership and configuration

| Scope | Configuration and responsibility |
|---|---|
| Web build | PORTAL_API_ORIGIN is the server-side rewrite target. Only /api/portal/* is forwarded by the checked-in Next configuration. Verify the owner already routes the separate /api/eval/* and /health/* surfaces to Hono. The frontend alone does not serve them. No provider keys belong in NEXT_PUBLIC variables. |
| Hono | PORT, WEB_ORIGIN, DATABASE_URL, TENANT_ID, MASTER_KEY, OPS_TOKEN, WEBHOOK_TOKEN, ENABLE_EVAL_HOOKS and LOG_LEVEL. Supply distinct private random 32-byte hex secrets and a UUID. Use one exact HTTPS origin. The server binds loopback, so verify existing proxy reachability. |
| API and worker | Share the database, tenant, master and credential mapping. Each process caps its database pool at 12 with a five-second connection timeout. Budget across replicas. TMS_BASE_URL is fixed. TMS_API_KEY, TMS_RATE_LIMIT_PER_MINUTE, TMS_REQUEST_TIMEOUT_MS and TMS_MAX_ATTEMPTS stay server-side. |
| Background work | WORKER_ENABLED, WORKER_CONCURRENCY, WORKER_POLL_MS, WORKER_LEASE_MS, WORKER_RECOVERY_MS, WORKER_DRAIN_MS, NDR_POLL_INTERVAL_MS, NDR_PAGE_SIZE, REMINDER_DELAY_MINUTES, OBSERVATION_MINUTES and RESCUE_MATURITY_DAYS. Keep lease longer than twice the carrier request timeout. |
| Policy | ALLOW_PREPAID defaults false. AI_PROVIDER defaults local. AI_MODEL, AI_API_KEY or OPENROUTER_API_KEY, AI_TIMEOUT_MS, AI_MAX_ATTEMPTS, AI_MAX_INPUT_CHARS and CONVERSATION_TURN_TIMEOUT_MS belong only to backend processes. |
| Isolated tests | ENABLE_LIVE_SANDBOX_TESTS, ENABLE_PAID_EVAL, EVAL_PROVIDER, EVAL_MODEL_NAME and EVAL_MODEL_KEY are optional. Leave both switches false in routine environments. See .env.example. |

The existing entry points are bun run dev:api, bun run dev:worker and bun run dev:web. The worker-only process runs even if the combined worker switch is off. It can poll the real carrier. Use the synthetic [demo](phase-4-demo.md) for offline work. A request-bound frontend cannot prove background processing. The owner must demonstrate the existing worker entry point or equivalent authorized durable drain while all browser tabs are closed. Observe a fresh heartbeat, a due reminder, a recovered lease and a reconciled action. If this path is absent, keep automation paused until the owner provides a supervised worker on the existing architecture.

## Owner verification

1. Check the reviewed four-migration chain and backfill on a disposable copy. Preserve the existing master. Compare generation hashes and row counts. Before any separately authorized migration, secure a restorable backup. On failure stop consumers, reconcile in-flight work, revert compatible binaries or restore an isolated copy for review. Never replay uncertain writes during rollback.
2. Check liveness and readiness with the worker operating. With WORKER_ENABLED=true readiness requires a heartbeat within 120 seconds. With workers intentionally disabled it tests tenant binding, credential circuit and DB only. Verify denial of unauthorized operator queries and that operational hosts keep evaluator hooks disabled.
3. On the intended evaluator host only, confirm ENABLE_EVAL_HOOKS=true and use the [exact contract](evaluation.md) with an authorized disposable fixture. Preserve the supplied key, body and optional idempotency header. Check no false success on timeout. Default turn wait is 60 seconds, configurable to 120 seconds. Bun idle timeout is 150 seconds. No external request timeout was verified. Confirm actual gateway limits before judging long turns.
4. Confirm TLS, access-log redaction, same-origin cookies, no-store and unbuffered SSE. Disconnect, reconnect and test the authenticated polling fallback. Inspect owner and visible sequence after reload. Check the carrier timeline independently. Verify a later delivery observation before claiming a rescue.
5. Record the public repository creation time relative to unlock, public visibility, approved submission commit, clean frozen install and hosted CI evidence. This checkout includes previously uncommitted Phase 1–4 files needed by the tests. Review them together and exclude all ignored private data. No hosting or repository settings were changed.
