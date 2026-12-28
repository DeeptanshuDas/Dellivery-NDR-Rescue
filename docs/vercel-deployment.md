# Deploying DeliveryRescue

The connected Vercel project is `dellivery-ndr-rescue`. On 28 December 2026 its verified production alias was [dellivery-ndr-rescue-sandy-one.vercel.app](https://dellivery-ndr-rescue-sandy-one.vercel.app). The [current release check](production-readiness.md) records a failed backend on the existing deployment. Local changes need an authorized release before retesting.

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
2. Back up the intended PostgreSQL 18+ database and pause older workers before applying migrations. The four committed migrations are additive to the existing project history. Review pending operations for your database. Use the provider's migration-capable connection for `DATABASE_URL` during the migration and its appropriate runtime connection afterwards.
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

## Worker and access

Start `bun run worker` in a separate supervised process on a trusted existing host, using the same production database, secrets and evaluator setting. For a live walkthrough the host can be the presenter’s machine if it can reach both dependencies. Keep it awake. Set `WORKER_ENABLED=true` so readiness checks the 120-second heartbeat. Inspect authenticated `GET /api/workflows/metrics` for pending jobs and lag. If no supervisor is available, `bun run worker:once` handles one due reminder/silence/outbox job, up to two recovering conversations and one regular job. Repeat while work remains. Manual mode requires explicit feed sync and provides no scheduling guarantee. It does not maintain a heartbeat.

The connected Hobby plan allows daily cron within the scheduled hour. That cadence cannot support two-hour reminders. The normal worker polls every second with jitter, runs recovery about every 15 seconds and enqueues scans about once a minute. Leases and due times live in PostgreSQL. Fluid Compute on Hobby has a 300-second maximum. Streams end after about 45 seconds and reconnect. Conversation deadlines default to 60 seconds. No background loop runs in the HTTP handler. No public scheduler endpoint or infrastructure change is needed.

Issue a private staff invitation with `bun run portal invite operator Facilitator | Set-Clipboard`. Do not paste the invitation into reports. Use the [walkthrough](demo-walkthrough.md).

## After an authorized release

Confirm the alias still belongs to the intended project, then run the read-only check. The URL must exactly match the configured origin. No redirects are followed.

```powershell
$env:WEB_ORIGIN = 'https://dellivery-ndr-rescue-sandy-one.vercel.app'
bun run demo:smoke $env:WEB_ORIGIN
```

For the full run, start the worker, verify that the local shell uses the same database and secrets as the release, and enable evaluator hooks on the isolated deployment. This command sends the dedicated sandbox key to that verified origin and can book four fresh sandbox reattempts. Run only when these writes are intended.

```powershell
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try { bun run demo:smoke $env:WEB_ORIGIN --live } finally { $env:ENABLE_LIVE_SANDBOX_TESTS = 'false' }
```

The equivalent PowerShell entry point is `./scripts/Run-LiveShowcase.ps1 -PublicUrl $env:WEB_ORIGIN` with optional `-LiveWrites` under the same flag. Timestamped JSON goes to `data/reports/smoke-*.json`. Require PASS on all live checks. Investigate any inconclusive confirmation against carrier state before retrying. Disable the demo switch and hooks after judging. Roll back only to a previously verified compatible release, preserving the database, tenant binding and encryption key.

Official references include [Services](https://vercel.com/docs/services), [Hono](https://vercel.com/docs/frameworks/backend/hono), [system variables](https://vercel.com/docs/environment-variables/system-environment-variables), [function limits](https://vercel.com/docs/functions/limitations) and [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing).
