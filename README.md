# Delivery Rescue

**Browser practice** — Select **Try the demo** on the new homepage, or run `bun run demo:browser` and open `data/reports/DeliveryRescue-Demo.html` in Chrome. The customer chat and operations timeline use a simulated carrier in the browser. No credentials are needed. See the [practice script](docs/demo-walkthrough.md#public-practice-in-a-browser).

**Local demo on the prepared Windows machine** — Run `node scripts/operations-demo.mjs` and keep the terminal open. Select shipment **1010** and **Open customer chat**. The demo uses 24 synthetic cases and a simulated carrier. Run `node scripts/operations-demo.mjs --check` separately for the automated rehearsal.

**Hosted demo pending access, 31 December 2026.** The previous alias returned HTTP 404 and the requested v5ms deployment returned HTTP 503 for readiness. Use browser practice until the owning Vercel project is connected and the release checks pass. The [earlier production checks](reports/vercel-smoke-20261230T185525Z.json) cover 1,990 feed records, four language bookings and zero extra events after replay. See [release status](docs/production-readiness.md) and [worker setup](docs/vercel-deployment.md#continuous-worker).

Start with the [five-minute demo](docs/demo-walkthrough.md), [deployment guide](docs/vercel-deployment.md), [environment inventory](docs/environment-variables.md), [audit](docs/deployment-audit.md), [coverage matrix](docs/requirement-traceability.md) and [known limitations](docs/known-limitations.md).

Delivery Rescue helps a courier's operations team resolve failed deliveries. It imports **non-delivery reports (NDRs)**, asks the customer what should change in a multilingual web chat, and verifies the authorized change against the carrier's **transport management system (TMS)**. Operators can take over a case, inspect its history and track whether the shipment eventually arrives.

A customer can ask for "kal subah", review the exact date and morning slot, then confirm with "haan". If the carrier books the slot but loses the response, the system reads the shipment again before it tells the customer the booking succeeded. **A verified booking and a delivered rescue are separate outcomes.**

[Quick start](#quick-start) · [Architecture](#architecture) · [Rescue workflow](#rescue-workflow) · [Sandbox setup](#sandbox-setup) · [API reference](#api-reference) · [Testing and evaluation](#testing-and-evaluation) · [Troubleshooting](#troubleshooting)

The WhatsApp-style web chat and operations console use a PostgreSQL worker. Live WhatsApp delivery, outbound voice and per-brand policy configuration are outside the current implementation.

## Quick start

The local demo runs the application against PostgreSQL and a simulated HTTP carrier. It creates 24 synthetic cases by default and needs no carrier credentials, AI key or private pilot data.

### 1. Install the prerequisites

| Tool | Requirement |
| --- | --- |
| Node.js | 24 or later. CI uses 24. |
| Bun | 1.4.0, pinned in [package.json](package.json) |
| PostgreSQL | 18 or later, with a running local server and the client tools on `PATH` |
| PowerShell | 7.1 or later for the masked input examples |
| Browser | Any modern browser for the demo. Playwright uses installed Chrome on Windows. |

The checked-in [Compose file](docker-compose.yml) runs PostgreSQL 16 on port 5433. Use a separate PostgreSQL 18+ instance for this schema. The examples use port 5432. Leave existing volumes intact.

For a new checkout, run these commands. If you already have the repository, start in its root and skip the first two lines.

```powershell
git clone https://github.com/DeeptanshuDas/Dellivery-NDR-Rescue.git DeliveryRescue
Set-Location DeliveryRescue
node --version
bun --version
psql --version
bun install --frozen-lockfile
```

### 2. Initialize PostgreSQL

Use an empty, disposable database for the demo and tests. Adjust the role and port for your local installation. If you already created the database, skip `createdb`. Enter a URL shaped like `postgresql://USER:PASSWORD@127.0.0.1:5432/rescue_test` at the prompt. URL-encode special characters in credentials.

```powershell
createdb -h 127.0.0.1 -p 5432 -U postgres rescue_test
$env:DATABASE_URL = Read-Host 'Local rescue_test PostgreSQL URL' -MaskInput
$env:WEB_ORIGIN = 'http://127.0.0.1:3000'
$env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3001'
$env:AI_PROVIDER = 'local'
$env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
$env:ENABLE_EVAL_HOOKS = 'false'
$env:ENABLE_PAID_EVAL = 'false'

bun run db:generate
bun run db:deploy
bun run build:web
```

- `db:generate` emits the Prisma 8 contract and TypeScript definitions. It does not create tables.
- `db:deploy` calls `db:migrate`, applies the four checked-in migrations and runs [the backfill](scripts/backfill.ts). This also installs the [portal change triggers](scripts/portal-events.sql) and marks ambiguous legacy dispatches for review.
- `build:web` builds Next.js. The portal resolves its backend at request time.

Keep this shell open. Environment variables set in PowerShell apply to the current shell and its children. The browser suite expects `127.0.0.1`, a database name ending in `_test` and no URL query string. For the optional upgrade test, use a **different empty database** before applying migrations to it.

### 3. Start the demo

Run each terminal from the repository root. Leave ports 3000 and 3001 free before starting.

**Terminal A** — In the initialized shell, start the demo API, local carrier and supervised worker. Wait for `Demo ready`.

```powershell
bun run demo:portal
```

**Terminal B** — Start the built web app.

```powershell
bun run --cwd apps/web start -H 127.0.0.1 -p 3000
```

**Terminal C** — Enter the same test database URL and copy the operator invitation. Paste it into a private browser window. Use a separate browser profile for the customer.

```powershell
$env:DATABASE_URL = Read-Host 'Same rescue_test PostgreSQL URL' -MaskInput
$links = Get-Content -Raw data/reports/portal-demo.json | ConvertFrom-Json
$links.ops | Set-Clipboard
```

After opening the operator link, copy the customer invitation and open it in the other profile.

```powershell
$links.cases[5].customer | Set-Clipboard
```

The invitations are single-use secrets. Clear the clipboard after use and keep `data/reports/` private. A new demo run generates fresh links.

### 4. Verify a rescue

1. In the operations queue, search for **1015** and open the case matching customer index 5.
2. In terminal C, run `bun run demo:event loss 5`. The simulated carrier will apply the next change and interrupt the response.
3. In customer chat, send **kal subah**. The demo clock is fixed at 24 December 2026, 13:30 IST. Check the proposed **25 December morning** slot, then send **haan**.
4. In the case timeline, follow the dispatch, lost response, reconciliation and verification. The booking should be verified before any delivery is recorded.
5. Run `bun run demo:event delivered 5` in terminal C. Open **Performance** and inspect the shipment contributing to **Rescued**. This command inserts a separate synthetic carrier observation.

To try human takeover, open case **1020** and the customer invitation at index 10. Ask for tomorrow morning, claim the case before confirmation, then change the request to evening. Add a private note, reply as the operator and resume automation. The corrected slot needs fresh confirmation. See the [full demo](docs/phase-4-demo.md) for investigation steps.

Stop both services with Ctrl+C before running browser tests or starting the regular API.

## Architecture

The TypeScript monorepo runs a Next.js frontend, a Hono API on Bun and a background worker. PostgreSQL stores business state, job leases, request budgets and the event stream used to refresh the browser. The API and worker share the same orchestration and carrier client code.

```mermaid
flowchart TD
    Web["Next.js · customer chat and operations desk"] -->|Portal requests| API["Hono API"]
    API -->|Server-sent events| Web
    Hook["Carrier webhook"] -->|Signal| API
    API --> Core["Ingestion, conversations and execution"]
    Worker["Worker · polling, reminders and recovery"] --> Core
    Core --> Agent["Language extraction and policy planner"]
    Agent -.->|Optional extraction| Model["OpenAI or OpenRouter"]
    Core <--> DB[("PostgreSQL")]
    Core --> Client["TMS client and shared rate limiter"]
    Client <--> TMS["Carrier API or local fixture"]
```

### Where the implementation lives

| Component | Responsibility |
| --- | --- |
| [Web app](apps/web/app) | Next.js 16, React 19 and Tailwind CSS. Customer chat at `/chat/{id}`, queue at `/ops`, case investigation at `/ops/cases/{id}` and performance at `/ops/metrics`. |
| [Shared runtime](apps/backend/src/runtime.ts), [Bun launcher](apps/backend/src/index.ts) and [Vercel function](apps/backend/src/server.ts) | Both entry points initialize the tenant, database pool and [Hono routes](apps/backend/src/app.ts). Only the Bun launcher starts worker loops. |
| [Ingestion](apps/backend/src/ingestion) and [TMS client](packages/tms-client/src/index.ts) | Scan carrier pages, verify webhook signals, fetch shipment state, check pincodes and send authorized mutations with timeouts and rate limits. |
| [Channels](apps/backend/src/channels.ts) and [orchestration](apps/backend/src/orchestration) | Isolate web and evaluator sessions, persist messages, manage ownership, schedule reminders and advance confirmed plans. |
| [Agent](packages/agent/src) and [contracts](packages/contracts/src) | Extract language and intent, validate typed inputs with Zod, apply scheduling and consent rules, and render local replies. The agent has no database or carrier client. |
| [Executor](apps/backend/src/execution/execution.ts) | Record each authorized step, dispatch it, compare fresh evidence with the baseline and route uncertain results to review. |
| [Database](packages/database/src) | Prisma 8 defines the schema and migration history. Parameterized `pg` queries implement transactions, locks, job claims, encrypted conversation storage and the shared quota. |
| [Portal](apps/backend/src/portal) | Exchange invitations, enforce roles, handle takeover, publish scoped changes and compute metrics from consistent snapshots. |
| [Evaluation](packages/evaluation/src), [tests](tests) and [CI](.github/workflows/ci.yml) | Replay labelled cases, compare actual effects with expected actions, inject faults and exercise the browser against a local carrier. |

### Data model

The [Prisma contract](packages/database/src/prisma/contract.prisma) defines the records below. The [migration chain](packages/database/migrations/app) adds the foundation, conversations, durable workflows and chat operations in that order.

| Area | Main records and relationships |
| --- | --- |
| Intake | A `Tenant` scopes shipments by air waybill (AWB). Each `NDREvent` identifies a failed attempt and has a `RescueCase`. `SyncRun` and `IngestionReceipt` track scans and duplicates. |
| Conversation | A case can have one `Conversation`. Ordered `Message` records preserve the transcript. `ConversationTurn` records the processing state and evidence for each input. |
| Authorization | A versioned `ResolutionPlan` binds customer consent to an ordered set of `ResolutionStep` records. `ActionExecution` holds the write key, dispatch state, baseline and verification result. |
| Background work | `Job` tracks availability, attempts, owner, lease expiry and generation. `RateLimitReservation` coordinates carrier traffic across processes. |
| Support and visibility | `CustomerOptOut`, `Reminder`, `Escalation`, `Assignment` and `CaseNote` govern contact and ownership. `PortalGrant` controls access and `PortalChange` drives refreshes. |
| Evidence | `TimelineEvent` records the operational history. `Outcome` stores observed delivery, failed reattempt and return events separately from the execution ledger. |

## Rescue workflow

### From a failed attempt to customer consent

1. **Import and reconcile.** The worker scans open and closed NDR pages. A webhook queues a receipt for verification against the carrier feed. The ingestion pipeline deduplicates by tenant and carrier event ID, checks the AWB and creates a case. Polling and webhooks alone never contact the customer or authorize a change.
2. **Check eligibility.** The worker fetches the shipment and checks the current event. A queued case moves to `READY_FOR_CONVERSATION`, `CLOSED` or `REVIEW`. An explicit conversation start rechecks for one unambiguous open event, an eligible shipment and no suppression.
3. **Understand the request.** The [conversation service](apps/backend/src/orchestration/conversation.ts) saves the greeting and accepts ordered turns in English, Hindi, Hinglish or Tamil. Local rules are the default. An optional model receives restricted vocabulary and placeholders. The server checks the extracted evidence against the original message.
4. **Propose a change.** The [planner](packages/agent/src/planner.ts) asks for missing information, checks serviceability and interprets dates in India Standard Time. The scheduling window covers today through three days ahead, excluding Sundays. The web flow checks whether the slot is still available at proposal, confirmation and dispatch.
5. **Bind consent.** The [resolution service](apps/backend/src/orchestration/resolution.ts) records the proposal revision, action digest and ownership version. A valid confirmation links the inbound turn to that exact revision and creates the ordered steps in one transaction. A correction supersedes the pending proposal.

### Dispatch and verification

```mermaid
flowchart TD
    Plan["Confirmed plan"] --> Check{"Current owner, consent and eligibility?"}
    Check -->|No| Hold["Stop unsent work and reassess"]
    Check -->|Yes| Save["Save baseline and dispatch key"]
    Save --> Send["Send one authorized step"]
    Send -->|Response or timeout| Read["Read shipment and fresh timeline"]
    Read --> Match{"Expected change verified?"}
    Match -->|Yes| Verified["Mark step VERIFIED"]
    Match -->|Pending| Retry["Schedule a bounded recheck"]
    Retry --> Read
    Match -->|Conflicting or exhausted| Review["Human review"]
    Verified --> Next{"More steps?"}
    Next -->|Yes| Check
    Next -->|No| Reply["Report the verified result"]
```

For an address change followed by a reattempt, the executor verifies the address first. If scheduling then fails, the address stays verified and the reply explains that the slot remains unconfirmed. A recovery attempt must respect the existing ledger and any new consent requirements.

| Action | Evidence required from the carrier |
| --- | --- |
| `reattempt` | New schedule event and matching status, date, slot and identifying note |
| `address` | New address event and matching address line, landmark, city and pincode |
| `payment-mode` | New payment-link event and `PREPAID_PENDING`. Settlement remains unknown. |
| `rto` | Return-to-origin (RTO) confirmation with matching status and reason. Physical return is tracked separately. |
| `opt-out` | New opt-out event and confirmed suppression flag |

A successful HTTP response alone cannot establish the result. A lost response triggers reconciliation against the pre-dispatch state. An unresolved write can block later changes to that shipment. The carrier's deduplication window and exclusive authorship of unkeyed events remain unverified. See the [carrier contract](docs/api-contract.md) and [worker recovery procedures](docs/phase-3-runbook.md).

### Background processing and human takeover

- **Recovery.** Workers claim eligible jobs with PostgreSQL `FOR UPDATE SKIP LOCKED`. An expiring lease and incrementing generation prevent a stale worker from committing a later owner's result. The recovery loop reclaims expired jobs and resumes interrupted turns.
- **Silence and STOP.** By default, a web conversation gets one reminder after 120 minutes, followed by another 120-minute observation window. Continued silence goes to review. STOP immediately suppresses further outreach, cancels pending work and records carrier opt-out as a separate operation.
- **Ownership.** Operators can claim a case, inspect a masked transcript, add private notes and send web replies. Supervisors can transfer ownership. Claiming interrupts unsent automation. Reconciliation continues for dispatched work. Resume checks the latest message and ownership version before proposing a correction.
- **Live updates.** Domain changes and portal notifications commit together. Server-sent events (SSE) carry scoped change identifiers. The browser fetches a fresh authorized snapshot, reconnects using a cursor and falls back to polling during interruptions.

### How the dashboard counts results

**Contacted** counts cases with visible or accepted outreach. **Resolved** counts eligible cases with a fully verified plan containing a reattempt, payment-mode change or RTO decision. An address update alone can leave scheduling open.

**Rescue rate** divides mature shipments delivered after a verified recovery intervention by all mature eligible shipments. The first eligible matching NDR starts the window, seven days by default. Missing final observations remain unknown. With no final coverage the rate is unavailable. A trusted operator can run `bun run portal observe CASE_UUID` to read a later carrier timeline and import timestamped outcomes. See [metric definitions](docs/metrics.md) for filters, durations, reattempt success and final RTO.

## Sandbox setup

Use this path for regular development with an authorized carrier sandbox account. The [offline demo](#quick-start) is self-contained. Stop it first and use **fresh shells** so a test `DATABASE_URL` cannot override your development settings.

### Configure the API and worker

Create a separate development database and copy the template only if the root `.env` is absent.

```powershell
createdb -h 127.0.0.1 -p 5432 -U postgres rescue_dev
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit the private root `.env` using [the template](.env.example) and [configuration validator](apps/backend/src/config.ts). Bun loads the file for root scripts. Explicit process variables take precedence.

| Settings | Values and behavior |
| --- | --- |
| `DATABASE_URL`, `TENANT_ID` | Point to `rescue_dev` and use a stable UUID for the operational tenant. Startup creates the tenant binding if absent. |
| `MASTER_KEY`, `OPS_TOKEN`, `WEBHOOK_TOKEN` | Generate three independent 32-byte hex secrets. Keep them distinct from the carrier key. All API and worker replicas need the same master key to recover encrypted state. |
| `TMS_BASE_URL`, `TMS_API_KEY` | Keep the fixed origin from the template. Supply a nonempty, authorized sandbox key. For health checks alone, use an inert placeholder, `WORKER_ENABLED=false` and only `dev:api`. |
| `PORT`, `WEB_ORIGIN`, `PORTAL_API_ORIGIN` | Use `3001`, `http://127.0.0.1:3000` and `http://127.0.0.1:3001` locally. The last value overrides the standalone web server's local API target. |
| `WORKER_ENABLED`, `WORKER_CONCURRENCY`, `WORKER_LEASE_MS` | Defaults are true, 4 slots and 60,000 ms. The lease must exceed twice `TMS_REQUEST_TIMEOUT_MS` (10,000 ms by default). |
| `NDR_POLL_INTERVAL_MS`, `NDR_PAGE_SIZE`, `TMS_RATE_LIMIT_PER_MINUTE` | Defaults are 60,000 ms, 50 rows and a shared maximum of 30 attempts per rolling minute per key. The client honors carrier cooldowns. |
| `AI_PROVIDER`, `AI_MODEL` | `local` needs no model key. For `openai`, set `AI_API_KEY` and a model such as `gpt-4.1-mini`. For `openrouter`, use `OPENROUTER_API_KEY` or `AI_API_KEY` and a slug such as `openai/gpt-4.1-mini`. |
| `ALLOW_PREPAID`, `ENABLE_EVAL_HOOKS`, `ENABLE_LIVE_SANDBOX_TESTS`, `ENABLE_PAID_EVAL` | Leave all false for routine development. Prepaid permission applies to the deployment. Keep evaluator sessions isolated from operations. |
| `REMINDER_DELAY_MINUTES`, `OBSERVATION_MINUTES`, `RESCUE_MATURITY_DAYS`, `LOG_LEVEL` | Defaults are 120, 120, 7 and `info`. Other log levels are `error` and `silent`. |

To generate values locally, run `[guid]::NewGuid()` for the tenant and `node -p "require('node:crypto').randomBytes(32).toString('hex')"` once per secret in a private terminal. Keep secrets out of logs, Git and `NEXT_PUBLIC_*`. Preserve the master key across restarts.

### Start services

In the API shell, supply the same development URL as the root `.env` to the Prisma CLI and backfill. For an existing database, back it up and stop older workers before migrating.

```powershell
$env:DATABASE_URL = Read-Host 'Development PostgreSQL URL' -MaskInput
bun run db:generate
bun run db:deploy
bun run dev:api
```

In a second shell, run `bun run dev:worker` **only with an authorized carrier key**. This command starts the worker even when `WORKER_ENABLED=false`. It polls the carrier and processes pending actions. Alternatively, `bun run dev` starts the API in watch mode with background work controlled by `WORKER_ENABLED`. Use one startup arrangement at a time.

In the web shell, run the following and open invitations using the exact configured origin.

```powershell
$env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3001'
bun run dev:web
```

### Check health and open a conversation

Use a separate private PowerShell session. The health endpoints are available without an operator token. The first checks the HTTP server. The second checks the database, tenant binding, credential block state and, when enabled, a worker heartbeat less than 120 seconds old.

```powershell
$base = 'http://127.0.0.1:3001'
Invoke-RestMethod "$base/health/live"
Invoke-RestMethod "$base/health/ready"
$token = Read-Host 'OPS_TOKEN' -MaskInput
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod "$base/api/ndr?status=open&limit=10" -Headers $headers
```

With the authorized sandbox running, start a web conversation for a known eligible **sandbox AWB**. The NDR list exposes internal IDs. The start route takes the carrier's AWB.

```powershell
$body = @{ awb = (Read-Host 'Eligible sandbox AWB') } | ConvertTo-Json
$chat = Invoke-RestMethod "$base/api/conversations" -Method Post -Headers $headers -ContentType 'application/json' -Body $body
```

After verifying the identities, issue private invitations from the repository root. Run each command separately and open the copied link before copying the next.

```powershell
bun run portal invite operator Asha | Set-Clipboard
bun run portal invite customer customer $chat.conversation_id | Set-Clipboard
```

Staff roles are `viewer`, `operator` and `supervisor`. Regular invitations expire in 15 minutes and can be exchanged once for a two-hour HttpOnly session. Customer links are scoped to one web conversation. The [portal API](docs/phase-4-api.md) describes cookie, origin, role and command checks.

## Vercel services

Use the repository root as the project root. [vercel.json](vercel.json) selects the first matching service and preserves the request path.

| Public path | Handler |
| --- | --- |
| `/api/portal` and descendants | The `web` route handler forwards requests to `backend` through the runtime binding. Cookies, origin checks and event streams stay on the browser's origin. |
| Other `/api` paths, `/health/live` and `/health/ready` | The `backend` Hono function applies its existing authorization and health checks. |
| Remaining paths | `web` serves the portal pages and assets. There is no docs service or public documentation route. |

1. CI uses Node.js 24 and the connected project uses Node.js 26. Install workspaces with `bun install --frozen-lockfile` and apply the [migrations and backfill](#start-services) separately to the intended environment. Builds never run migrations. The Node Hono entry is built as `apps/backend/dist/index.js`. Keep the Bun worker separate.
2. Configure `DATABASE_URL`, `TENANT_ID`, `MASTER_KEY`, `OPS_TOKEN`, `WEBHOOK_TOKEN`, `TMS_API_KEY` and the exact public HTTPS `WEB_ORIGIN` without a trailing slash. Match the origin to each environment. Keep `ENABLE_EVAL_HOOKS=false` outside isolated evaluation. See [sandbox setup](#sandbox-setup) for key requirements.
3. Let Vercel inject `BACKEND_URL` into `web`. Leave it out of project settings and local files. `PORTAL_API_ORIGIN` is only for running Next.js separately. Leave `PORT` unset when running all services together.
4. Run `bun run worker` separately on a supervised host with the same tenant, credentials and database. This process polls the carrier and executes queued actions. Keep `WORKER_ENABLED=true` for readiness to require a fresh heartbeat. For isolated HTTP checks without a worker, set it to `false`.

From the repository root, run `vercel dev` or `vercel dev --local` for an unlinked checkout with locally supplied settings. Match `WEB_ORIGIN` to the CLI's browser URL. Verify `/ops` and `/health/live` return 200, `/docs` returns 404, and `/api/portal/ops/events` without a session returns 401 against a migrated database. Check `/health/ready` after starting the worker.

## API reference

The Next.js route handler forwards only `/api/portal/*`. With standalone local servers, send health, webhook, operator and evaluator requests directly to Hono on `127.0.0.1:3001`. The web server alone cannot run background recovery.

| Access | Method and path | Purpose |
| --- | --- | --- |
| Public health | `GET /health/live`, `GET /health/ready` | Process and dependency checks |
| Webhook token | `POST /api/webhooks/tms/{opaqueToken}` | Validate the signal and queue carrier verification |
| Ops bearer | `POST /api/ndr/sync`, `GET /api/sync-runs/{id}` | Queue a scan and inspect its progress |
| Ops bearer | `GET /api/ndr`, `GET /api/ndr/{id}`, `GET /api/shipments/{awb}/timeline` | Filter NDRs by reason or status and inspect recorded events |
| Ops bearer | `POST /api/conversations`, `GET` or `POST /api/conversations/{id}/messages` | Start with `{"awb":"..."}`, read redacted history or submit `{"text":"..."}` |
| Ops bearer | `POST /api/conversations/{id}/claim` or `/resume` | Pause or resume an eligible web conversation |
| Ops bearer | `GET /api/workflows/{view}` where `view` is `metrics`, `pending`, `dead`, `unresolved` or `reviews` | Inspect job health, outstanding actions and escalations |
| Ops bearer | `GET /api/workflows/shipments/{id}/trace` or `/timeline` | Reconstruct the workflow using an internal shipment UUID |
| Portal session | `POST /api/portal/exchange`, then `/api/portal/chat/*` and `/api/portal/ops/*` | Exchange a single-use invitation, load snapshots, stream updates and issue role-checked commands |
| Isolated evaluator | `POST /api/eval/conversations`, `POST /api/eval/conversations/{id}/messages` | Start with `awb` and `tms_api_key`, then send turns using the returned conversation ID |

Operator requests use `Authorization: Bearer <OPS_TOKEN>`. For retries of the same conversation message, reuse its `Idempotency-Key`. Give each new turn a new key. Portal requests use a session cookie and portal POSTs require the exact origin, JSON and `X-Rescue: 1`. A portal message response of `202` means the input was stored. Read the updated conversation for the result.

The evaluator routes return 404 unless `ENABLE_EVAL_HOOKS=true`. Enable them only on a controlled sandbox instance. Treat evaluator conversation IDs as secrets. See [request examples](docs/evaluation.md), [security controls](docs/security.md) and [operator recovery commands](docs/phase-3-runbook.md).

### Inspect a stalled case

Use the authenticated PowerShell session from [sandbox setup](#sandbox-setup). These calls only read operational state.

```powershell
$workflow = "$base/api/workflows"
Invoke-RestMethod "$workflow/metrics" -Headers $headers
$pending = (Invoke-RestMethod "$workflow/unresolved" -Headers $headers).items
if ($pending.Count -gt 0) {
    $shipment = $pending[0].shipment
    Invoke-RestMethod "$workflow/shipments/$shipment/trace" -Headers $headers
    Invoke-RestMethod "$workflow/shipments/$shipment/timeline" -Headers $headers
}
```

Start with worker freshness, queue age and remaining carrier budget. Then compare the confirmed revision, dispatch and reconciliation events for the affected shipment. [Diagnostics](apps/backend/src/diagnostics.ts) reconstruct traces from committed events and track process-local counters for lease losses, model usage, authentication failures and SSE reconnects. Use the response's `X-Request-ID` to correlate HTTP logs. Keep tokens, AWBs and customer messages out of incident reports.

## Pilot demonstration

The public homepage separates measured replay and hosted evidence. The [29 December live matrix](reports/live-sandbox-20261229T061658Z.json) verified all 11 scenarios in a Vercel Sandbox with isolated storage and real carrier calls. Nine changes added one event each. Takeover and silence left the carrier unchanged. The first address attempt stopped before dispatch, and a fresh shipment passed after pacing was added. To open customer chat on a dedicated sandbox, enable `DEMO_CHAT_ENABLED=true`, issue an operator invitation and choose a current case in `/ops`. Use the case's Timeline and Actions tabs to inspect confirmation and verification.

After `bun run db:deploy`, run `bun run demo:init --pilot-only` from a trusted machine with the private files. Set `ENABLE_LIVE_SANDBOX_TESTS=true` temporarily for `bun run demo:sync` or the combined `bun run demo:init`. No historical AWBs are sent by the pilot importer. See the [full setup and smoke instructions](docs/vercel-deployment.md).

### Evaluation JSON contracts

With `ENABLE_EVAL_HOOKS=true`, POST `/api/eval/conversations` accepts `{"awb":"SANDBOX_AWB","tms_api_key":"EVALUATOR_KEY"}` and returns `{"conversation_id":"UUID","messages":[{"text":"…"}]}`. POST `/api/eval/conversations/{id}/messages` accepts `{"text":"Customer message"}` and returns `{"messages":[{"text":"…"}]}`. The supplied key determines the evaluator tenant. Keep the returned conversation ID private. Use a stable Idempotency-Key for retries of a turn. A timeout requires reconciliation.

Use the [Windows walkthrough](docs/pilot-showcase.md) for an isolated import, strict benchmark, HTTP hooks and authenticated customer and operator sessions. The [pilot results](docs/pilot-evaluation-results.md) and [sandbox verification](docs/sandbox-verification.md) separate local fixture evidence from hosted activity.

## Testing and evaluation

Run checks from the root with the [quick start](#quick-start) test environment. For browser tests, stop other services on ports 3000 and 3001 and build the web app first. Windows uses installed Chrome. On Linux, install Chromium with `node node_modules/@playwright/test/cli.js install --with-deps chromium`.

| Command | Coverage |
| --- | --- |
| `bun run lint` and `bun run typecheck` | Backend and shared TypeScript checks |
| `bun run --cwd apps/web lint` and `bun run --cwd apps/web check-types` | Frontend lint and type checks |
| `bun run build` and `bun run build:web` | Generate the contract and build both services, or build Next.js alone |
| `bun run test:production` | Import the built HTTP handler twice under Node with a migrated loopback test database |
| `bun run demo:smoke $env:WEB_ORIGIN` | Check the public homepage, health and portal without issuing mutations |
| `bun run test` | Unit tests for parsing, policy, calendar, carrier evidence and more |
| `bun run test:upgrade` | Migration and preservation of legacy data. Requires its own empty loopback `*_test` database. |
| `bun run test:integration` and `bun run test:faults` | Database, HTTP, isolation, consent, throttling and provider failures |
| `bun run test:workflows` and `bun run test:crash` | Durable actions, reminders, restart behavior and lost responses |
| `bun run test:e2e` | Playwright launches the synthetic API, worker, carrier and built Next.js app |
| `bun run test:regression` | Runs unit, integration, fault, workflow, crash, synthetic evaluation and browser suites in sequence |
| `bun run security:scan` and `bun audit --audit-level high` | Local release scan and registry-dependent dependency audit |

### Reproduce an evaluation

For synthetic fixtures, use a migrated test database and run the following.

```powershell
bun run eval:validate --source synthetic
bun run eval:smoke
bun run eval:report
```

The [evaluation runner](packages/evaluation/src/runner) replays inputs through the real conversation and execution code with a fixture transport. It compares committed carrier effects, the consent record and the verified ledger against the expected outcome. Reports and checkpoints stay under `data/reports/evaluation/{run-id}/`.

For authorized private replay, place `ndr_events.jsonl` and `sample_conversations.jsonl` in the ignored `data/pilot/` directory. Run `bun run eval:profile`, `bun run eval:validate`, `bun run eval:run` and `bun run eval:report` in order. Use `bun run eval:load` for feed load testing. Keep pilot data out of live requests.

The [recorded deterministic run](docs/evaluation-results.md) matched **300 of 300** pilot outcomes, verified **224 of 224** required fixture writes and handled **15 of 15** STOP cases. The pilot had already been used during development. These figures measure regression behavior on a simulated carrier. Live delivery rates, incremental savings and human language quality remain unmeasured. See the [methodology](docs/evaluation.md), [aggregate JSON](docs/evaluation-results.json) and [verification record](docs/phase-5-status.md).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Wrong Bun version | Use `Get-Command bun -All` to find competing installations. Confirm `bun --version` prints 1.4.0 in each shell. |
| Prisma reports a missing connection or tables | Set `$env:DATABASE_URL` in the current shell and run the root database scripts against the intended database. Check the server version, credentials and schema permissions. |
| API reports invalid configuration | Check the UUID, distinct secrets, nonempty TMS key, exact web origin without a trailing slash, and lease duration. The demo uses its own configuration. |
| Readiness returns 503 or sync stays queued | Check the database, tenant credential status and worker heartbeat. An API-only process cannot drain the scheduled queue by itself. |
| Portal rejects access or updates stall | Use a fresh invitation, check the exact host and port, verify the runtime API target and allow unbuffered SSE. Check the authenticated polling fallback. |
| Booking status is uncertain | Inspect the shipment trace, timeline and unresolved ledger entries. Follow the [reconciliation runbook](docs/phase-3-runbook.md) before attempting another change. |
| Browser suite fails at startup | Use a migrated loopback test database, free both ports, check Chrome or Chromium and run `bun run build:web` first. |

For further detail, see the [problem and assumptions](docs/discovery.md), [pilot data profile](docs/data-profile.md), [conversation design](docs/conversation-design.md), [operations runbook](docs/runbook.md) and [submission walkthrough](docs/submission-readiness.md).
