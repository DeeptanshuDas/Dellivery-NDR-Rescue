# Delivery Rescue | Phase 1

The backend records failed delivery attempts and verifies operator-authorized changes. It never contacts a customer. A webhook or poll cannot authorize a write. The live TMS decoder is provisional. Read [the API assumptions](docs/api-contract.md) before connecting a tenant.

## Windows setup

Use Bun 1.4.0, Node 24 and an empty PostgreSQL 18+ database. The existing docker-xompose.yml targets PostgreSQL 16. Leave its volume alone. Use a separate cluster for this contract. PostgreSQL 19 was tested locally. From the project root in PowerShell run the following with an account allowed to create a disposable database. Substitute your local role and port.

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

Only enable workers after assigning an authorized sandbox key and verifying the response contract. One tenant per process. The TMS origin is fixed. The shared budget is at most 30 attempts in 60 seconds per API key. WORKER_LEASE_MS must exceed twice TMS_REQUEST_TIMEOUT_MS. See .env.example for poll cadence, page size, attempt cap and default port. If startup fails, check the settings, database grants, version and migration state. See [operations](docs/runbook.md) for safety limits and recovery.

## Repository map

```text
apps/backend/src/       app, config, boot, ingestion, execution, metrics
packages/contracts/src/ Zod wire and action validators
packages/database/      Prisma 8 contract, generated files, migrations, queue and limiter
packages/tms-client/    injected HTTP transport, endpoint methods and scans
scripts/                profile-pilot.ts and guarded sandbox-fixture.ts
tests/                  unit, integration, faults, fake provider
docs/                   discovery, data profile, contract, runbook, status
.github/workflows/      ci.yml
```

The existing web, docs and UI starter packages remain outside the backend build. For offline profiling place only the two UTF-8 JSONL files in ignored data/pilot and run `bun run pilot:profile data/pilot`. Never import this data as live requests. See [discovery](docs/discovery.md), [aggregate profile](docs/data-profile.md) and [gate results](docs/phase-1-status.md).
Local verification passed 21 tests with 96 assertions, plus strict typecheck, lint, frozen install, migrations and build. Live provider verification remains pending.
