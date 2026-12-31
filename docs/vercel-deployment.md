# Deploying DeliveryRescue

The requested hostname is `dellivery-ndr-rescue-v5ms.vercel.app`. The previous sandy-one alias stopped serving the application. Verify ownership of v5ms in Vercel before deploying or configuring credentials. See [release status](production-readiness.md). The presenter and hosted smoke tests require a fresh server proof bound to the configured origin before sending credentials. An ORIGIN_UNVERIFIED error means the deployed build, demo flag, origin or operator key needs checking.

## Start a live presenter session

After database setup, use a trusted local terminal with the matching operations token and a dedicated sandbox tenant. Confirm the alias still belongs to this project. Leave the normal worker running for unattended operation. For a staffed demonstration with `DEMO_CHAT_ENABLED=true` and `WORKER_ENABLED=true`, this alternative drives a worker from the presenter terminal without a local copy of the database URL.

```powershell
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try { bun run demo:operate } finally { $env:ENABLE_LIVE_SANDBOX_TESTS = 'false' }
```

On the prepared Windows machine, use `node scripts/operations-demo.mjs --live` to start polling and automatically open the invitation. The manual commands above start the same worker. It verifies readiness and a nonempty queue after the first committed page. It keeps syncing in the background while the terminal is open and reports completion only after the final page. A feed synchronized within five minutes can be reused. Each invitation is private and valid for two minutes. From another PowerShell window at the repository root, run `Start-Process (Get-Content -Raw data/reports/operations-link.txt)`. Keep the first terminal open. Each authenticated worker request handles recovery and up to one queued job. Stopping this terminal ends polling. Without another worker the heartbeat becomes stale after 120 seconds. Use the dedicated worker for ongoing polling and closed-shipment reconciliation. Disable the demo flag after the session.

## Build and routing

Keep the project root at the repository root, the Services preset, and the existing [vercel.json](../vercel.json). Leave install, output and build overrides unset. The observed Vercel build used one Bun workspace install and separate Turbo builds. The project specifies Node 26.x. Local verification used Node 24.18 and Bun 1.4.0. The previous remote install used Bun 1.4.4.

| Request | Service | Entry |
| --- | --- | --- |
| `/api/portal/*` | web | Same-origin Next.js handler forwards to the runtime `BACKEND_URL` binding. |
| Other `/api/*`, `/health/live`, `/health/ready` | backend | Hono default export from `apps/backend/src/server.ts`. |
| Everything else | web | Next.js App Router in `apps/web`, including local fonts, static assets and the homepage. |

The backend build emits a single Node ESM service entry at `dist/index.js`. A Node import and liveness assertion run inside that build. The worker starts separately through `bun run worker`. Optional `bun run --cwd apps/backend build:worker` places its Bun bundle in `build/worker.js`, outside the HTTP output. Use a clean build for the first release after the entry correction.

## Initialize once, from the repository root

1. Configure [server variables](environment-variables.md) in a private shell and in the target environment. Verify the database, tenant, TMS key and master key belong together. The operator issuing invitations needs the same database and tenant, and an explicit browser origin.
2. Back up the intended database and pause older workers before applying migrations. The four committed migrations are additive to the existing project history. Review pending operations for your database. Use `DATABASE_URL` for runtime traffic and `DIRECT_URL` for the session-mode migration connection.
3. Extract the supplied private archive to the ignored `data/pilot/` directory. It must contain `ndr_events.jsonl`, `sample_conversations.jsonl`, `client_brief.md` and `kickoff_transcript.md`. Keep the files off Vercel. Run initialization from a trusted machine with database access.

```powershell
bun install --frozen-lockfile
bun run build
bun run db:deploy
bun run --cwd packages/database prisma db verify
bun run demo:init --pilot-only
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try { bun run demo:sync } finally { $env:ENABLE_LIVE_SANDBOX_TESTS = 'false' }
```

The root build emits the Prisma 8 contract and runs both service builds. The runtime uses the committed contract artifacts and a shared pg pool for transactional SQL. The deploy script runs Prisma migrations with `--no-advance-ref` and the existing backfill. Never reset a populated database. Neither service imports pilot data or migrates on boot.

For an integrated initialization after migrations, use `bun run demo:init` with the live flag enabled. It checks the tenant and schema, imports missing pilot data under a disabled tenant, reads the open carrier feed, processes only open scan jobs and checks a shortlist against fresh carrier state. Expect a masked summary with case paths and current service dates. On a timeout, inspect the persisted sync run and resume. No tenant provisioning or carrier POST is part of this command.

## Supabase release checks

Use the two URLs in the ignored root `.env`. The session connection uses port 5432 and the runtime connection uses 6543. The Supabase Root 2021 CA is included for server and hostname verification. It was obtained from [Supabase](https://supabase.com/downloads/prod-ca-2021.crt). Recheck the certificate against the project dashboard before its April 2031 expiry. Never disable peer verification.

1. Run `bun run db:supabase` for a read-only check of both poolers and the Prisma migration plan. The project and database must match. The release helper can derive the session port from the verified transaction URL for a one-time release without saving another production secret.
2. For an approved, empty project, run `bun run db:supabase --apply`. It applies the four migrations via `db:deploy`, installs the portal triggers, restricts the app tables to the backend and verifies the contract and access controls. It refuses a partial or unrelated schema. Review a partial deployment before resuming. The normal application build does not perform migrations.
3. Run `bun run db:supabase` again to verify the deployed contract and table access. The checked-in Prisma profile is postgres18. The migrations ran on Supabase PostgreSQL 17.12. Standard Prisma verification reports 23 differences because the original contract omits row-level security. Keep the protections enabled. The release helper verifies the contract signature separately and checks every reported difference against the fingerprint of a fresh migrated database with RLS enabled on all 23 tables. It also checks API grants and all nine portal triggers. Unexpected differences fail verification. Do not regenerate the fingerprint from a failing production database.

## Worker and access

### Separate carrier evaluation

The prepared Windows checkout has a dedicated tenant binding, the earlier interrupted run and a separate complete measurement. To request a new 11-case run on a network that reaches the carrier, use `powershell.exe -NoProfile -File .\scripts\Run-LiveShowcase.ps1 -FreshRun`. This command can write to the dedicated sandbox. It checks the key against the saved binding and shares the earlier shipment exclusion list. Each run records separate private evidence under `data/reports/showcase/runs/`. Review any uncertain action before another run. It exercises the local service with the hosted carrier. Use the production smoke command separately to test the Vercel endpoints.

### Continuous worker

Start `bun run worker` in a separate supervised process on a trusted existing host, using the same production database, secrets and evaluator setting. For a live walkthrough the host can be the presenter’s machine if it can reach both dependencies. Keep it awake. Set `WORKER_ENABLED=true` so readiness checks the 120-second heartbeat. Inspect authenticated `GET /api/workflows/metrics` for pending jobs and lag. If no supervisor is available, `bun run worker:once` handles one due reminder/silence/outbox job, up to two recovering conversations and one regular job. Repeat while work remains. Manual mode requires explicit feed sync and provides no scheduling guarantee. It does not maintain a heartbeat.

The connected Hobby plan allows daily cron within the scheduled hour. That cadence cannot support two-hour reminders. The normal worker polls every second with jitter, runs recovery about every 15 seconds and enqueues scans about once a minute. Leases and due times live in PostgreSQL. Fluid Compute on Hobby has a 300-second maximum. Streams end after about 45 seconds and reconnect. Conversation deadlines default to 60 seconds. No background loop runs in the HTTP handler. No public scheduler endpoint or infrastructure change is needed.

Issue a private staff invitation with `bun run portal invite operator Facilitator | Set-Clipboard`. Do not paste the invitation into reports. Use the [walkthrough](demo-walkthrough.md).

## After an authorized release

Confirm the alias still belongs to the intended project, then run the read-only check. The URL must exactly match the configured origin. No redirects are followed.

```powershell
$env:WEB_ORIGIN = 'https://dellivery-ndr-rescue-v5ms.vercel.app'
bun run demo:smoke $env:WEB_ORIGIN
```

For an attended check, keep the presenter terminal open and run `bun run demo:smoke $env:WEB_ORIGIN --attended` in the second window. This mode is pinned to the production alias. It needs the private OPS_TOKEN. It exchanges a temporary operator invitation, tests replay rejection and checks queue metrics, detail and evaluator input validation. It sends no carrier writes. A partial feed is INCONCLUSIVE and a disabled evaluator route is BLOCKED. Either makes the command exit nonzero. Validation alone cannot prove a live conversation.

To validate a single deployed language without direct database access, first run the attended check and wait for the feed to finish. The following command books one real sandbox reattempt when successful. Use only with authorization for a new booking. Keep the operator terminal running.

```powershell
$env:WEB_ORIGIN = 'https://dellivery-ndr-rescue-v5ms.vercel.app'
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try { bun run demo:smoke $env:WEB_ORIGIN --live --hosted-language=en } finally { $env:ENABLE_LIVE_SANDBOX_TESTS = 'false' }
```

The available codes are `en`, `hi`, `hinglish` and `ta`. Each invocation uses the operator API to check the queue, requires the existing private dedicated sandbox binding and excludes pilot and reserved shipments. It checks the date and slot before confirming, reads the carrier state, replays the same confirmation key and checks for one event again. Space runs at least a minute apart. Inspect the timestamped evidence before any further action on an incomplete run.

For the full run, start the worker, verify that the local shell uses the same database and secrets as the release, and enable evaluator hooks on the isolated deployment. The full runner needs the local pilot exclusion list and prior shipment reservation files. It waits up to five minutes per page for progress. This command sends the dedicated sandbox key to that verified origin and can book four fresh sandbox reattempts. Run only when these writes are intended.

```powershell
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try { bun run demo:smoke $env:WEB_ORIGIN --live } finally { $env:ENABLE_LIVE_SANDBOX_TESTS = 'false' }
```

The equivalent PowerShell entry point is `./scripts/Run-LiveShowcase.ps1 -PublicUrl $env:WEB_ORIGIN` with optional `-LiveWrites` under the same flag. Timestamped JSON goes to `data/reports/smoke-*.json`. Require PASS on all live checks. Investigate any inconclusive confirmation against carrier state before retrying. Disable the demo switch and hooks after judging. Roll back only to a previously verified compatible release, preserving the database, tenant binding and encryption key.

Official references include [Services](https://vercel.com/docs/services), [Hono](https://vercel.com/docs/frameworks/backend/hono), [system variables](https://vercel.com/docs/environment-variables/system-environment-variables), [function limits](https://vercel.com/docs/functions/limitations) and [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing).
