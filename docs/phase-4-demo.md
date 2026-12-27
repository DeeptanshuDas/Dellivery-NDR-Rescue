# Phase 4 walkthrough and runbook

## Local preparation

Use Node 24, Bun 1.4, Chrome on Windows and PostgreSQL 18 or later. Use a new, disposable database. The migration test requires a separate empty database. The commands below assume the PostgreSQL bin directory is in PATH and your local account can create databases. Supply authentication using your normal PostgreSQL configuration. Never run these tests against operational data.

```powershell
bun install --frozen-lockfile
createdb -h 127.0.0.1 -U postgres phase4_test
createdb -h 127.0.0.1 -U postgres upgrade4_test
$env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
$env:WEB_ORIGIN = 'http://127.0.0.1:3000'
$env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3001'
$env:DATABASE_URL = 'postgresql://postgres@127.0.0.1:5432/upgrade4_test'
bun run test:upgrade
$env:DATABASE_URL = 'postgresql://postgres@127.0.0.1:5432/phase4_test'
bun run db:deploy
bun run typecheck
bun run lint
bun run --cwd apps/web lint
bun run test
bun run test:integration
bun run test:faults
bun run test:workflows
bun run test:crash
bun run build
bun run build:web
bun run test:e2e
```

Leave ports 3000 and 3001 free before the browser suite. It starts a fresh synthetic tenant, separate worker, HTTP carrier and production Next server, then shuts those processes down. On Linux install the Playwright Chromium browser first. Screenshots of synthetic data are under `data/reports` with names such as `chat-360.png` and `queue-1440.png`. Test reports, database files and invitation secrets are ignored by Git. Protect this directory and discard expired invitation files.

## Five-minute demo

After testing, start `bun run demo:portal` in the configured shell. In a second terminal from the repository root run `bun run --cwd apps/web start -H 127.0.0.1 -p 3000`. In a third terminal set the same test DATABASE_URL and load the private links without printing them.

```powershell
$links = Get-Content -Raw data/reports/portal-demo.json | ConvertFrom-Json
$links.ops | Set-Clipboard
```

1. **Minute one.** Paste the operator invitation into a private browser window. Search for the last four digits 1015. Open that case. In a separate browser profile, use `$links.cases[5].customer | Set-Clipboard` and paste the customer invitation. Clear the clipboard after use. Refresh both tabs and confirm one greeting.
2. **Minute two.** Run `bun run demo:event loss 5`. Send “kal subah” in chat. The synthetic scheduling clock is Thursday, 24 December 2026 at 13:30 IST. Check the proposed 25 December morning slot. Send “haan”. The fake provider records the effect and drops the response. Watch the worker verify it by reading the shipment again.
3. **Minute three.** In the timeline compare Dispatch, Timeout or lost response, and Verified under one operation. Inspect the consent message, revision, date, slot and evidence. Performance shows a verified schedule. Run `bun run demo:event delivered 5` after verification. This separately imports a synthetic delivery event. Watch the rescue rate become available. Select Rescued to inspect the contributing shipment.
4. **Minute four.** Open case 1020 and use `$links.cases[10].customer | Set-Clipboard` in the customer profile. Send “tomorrow morning”, then claim the case before confirming. Send “tomorrow evening” as the customer. Save a private note and reply as the assigned operator. Confirm the note stays private and the assistant stays silent.
5. **Minute five.** Resume automation. Inspect the replacement revision and confirm only the evening slot. A supervisor investigating a wrong schedule should compare the masked request, consent sequence, earlier revision, worker dispatch and later observations. Use a justified 30-second reveal only when assigned. If the prior write is uncertain, wait for reconciliation. For a completed wrong booking, escalate to dispatch and open a fresh eligible case for a correction. Never force success or reuse old consent.

Use Ctrl+C in each service terminal when finished. The demo does not call the external TMS, send WhatsApp messages, process payments or require an AI credential. Its NDR dates are aged for the maturity demonstration. The scheduling clock is fixed and independent of database timestamps.

## Deployment

Apply all four Prisma migrations and the trigger/backfill step using `bun run db:deploy`. The existing Phase 4 migration adds grants, outbox changes, assignments, notes, observed outcomes and supporting fields. No reset is required. Keep the Phase 3 master key and database configuration consistent across processes. Use a dedicated operational tenant and separate evaluation and demo tenants. Set the exact public HTTPS `WEB_ORIGIN` on the API. The Next.js route handler reads the Vercel binding at runtime. Use `PORTAL_API_ORIGIN` only for a standalone local server. See [streaming and authentication](phase-4-api.md).

For local development use `bun run dev:api`, `bun run dev:worker` and `bun run dev:web` in separate shells with the same configuration. The real worker polls the configured carrier. Only start it with an authorized account. The standalone API disables the background loop. Keep evaluation hooks off on the operational deployment.

Provision identities through a trusted administrator on the server. After privately verifying staff identity and the appropriate role, capture the output of `bun run portal invite operator Asha` in a protected pipe. Other roles are viewer and supervisor. For an already-created web conversation use `bun run portal invite customer customer CONVERSATION_UUID`. Send the resulting single-use link only through an approved private channel. Never store the output in CI logs. For provider follow-up see [metric definitions](metrics.md).
