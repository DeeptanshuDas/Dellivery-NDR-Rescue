# Dellivery pilot walkthrough

Use [the measured benchmark](pilot-evaluation-results.md) and [the verification log](sandbox-verification.md) together. The offline queue comes from the pilot archive. Interactive local chat uses isolated test shipments. Hosted mode needs network access to the challenge sandbox. No customer phone or external messaging service participates.

## Start on Windows

Open PowerShell in the repository root. Use Node 24, Bun 1.4.0, Python 3, Chrome and PostgreSQL 18 or newer. This checkout already contains the local dependencies and a dedicated PostgreSQL 19 cluster created for this run. Its server is normally stopped. Do not start two processes on the same data directory.

```powershell
$env:Path = "$(Resolve-Path data/reports/node_modules/@oven/bun-windows-x64/bin);$(Resolve-Path data/reports/node_modules/@embedded-postgres/windows-x64/native/bin);$env:Path"
$env:DATABASE_URL = 'postgresql://showcase@127.0.0.1:55574/showcase_test'
$env:WEB_ORIGIN = 'http://127.0.0.1:3450'
$env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3451'
$env:AI_PROVIDER = 'local'
$env:ENABLE_EVAL_HOOKS = 'false'
$env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
$env:SHOWCASE_DROP_ACK = 'false'
pg_ctl -D data/reports/showcase-pg -l data/reports/showcase-pg.log -o "-h 127.0.0.1 -p 55574 -c max_connections=90 -c shared_buffers=64MB" -w start
```

The private cluster uses loopback trust for local tests. Use it only on a trusted workstation. For a new clone, install dependencies with `bun install --frozen-lockfile` and use a new disposable local database instead of the existing cluster commands. For example, use `createdb -h 127.0.0.1 -U postgres showcase_test` with your local PostgreSQL authentication, set DATABASE_URL for that database, then run `bun run db:migrate`. Keep the *_test suffix. Use the same environment in each shell. Never reset a database. No schema change is required beyond the four existing migrations.

## Reproduce the evidence

```powershell
bun run pilot:profile -- --zip '..\1797841775583-dellivery_pack_v1.1 (1).zip'
bun run pilot:import -- --mode offline
bun run pilot:eval -- --mode deterministic
bun run build
bun run build:web
bun run showcase:browser
bun run showcase:lost-response *> data/reports/showcase-loss.log
if ($LASTEXITCODE) { throw 'Restart check failed' }
$env:ENABLE_EVAL_HOOKS = 'true'
$env:SHOWCASE_DROP_ACK = 'true'
try { bun run showcase:fixture } finally {
  $env:SHOWCASE_DROP_ACK = 'false'
  $env:ENABLE_EVAL_HOOKS = 'false'
}
bun run showcase:report
```

The archive extractor accepts only the five expected regular files. It refuses conflicting local files. A repeated import makes two more idempotent passes. Data and invitations stay under ignored data directories. The replay uses fresh synthetic shipment contexts with the supplied customer turns and a fixed clock. Resume the same options with `bun run pilot:eval -- --mode deterministic --resume <run-uuid>`. A report can be rebuilt using `bun run showcase:report <run-uuid>`. The sanitized outputs are [individual rows](../reports/results.jsonl), [benchmark summary](../reports/summary.json) and [combined evidence](../reports/pilot-summary.json). Never publish the private run directory.

For a bounded model check, supply EVAL_PROVIDER, EVAL_MODEL_KEY and EVAL_MODEL_NAME privately. Set ENABLE_PAID_EVAL and ENABLE_MASKED_PILOT_MODEL to true only for the approved run. Use `bun run pilot:eval -- --mode model --concurrency 1 --calls 10 --limit 5`. The service masks input and uses fixed reply templates. The cap can stop the run early. Inspect its separate usage.json, rows.json and summary.json, including fallback and provider errors. The deterministic report rejects model runs. No provider access was established for this run.

## Five-minute walkthrough

Prebuild Next and finish the evidence commands first. Use separate PowerShell tabs with the same environment. Start Next once with `bun run --cwd apps/web start -H 127.0.0.1 -p 3450`. Each backend below uses the same API port, so stop the previous one with Ctrl+C before switching.

1. **0–1 minute** — Start `bun run showcase:offline`. In another shell, copy the single-use operator link using the snippet below. Open the viewer queue, point out OFFLINE_PILOT and filter by unknown language. There are 613 such cases in this pack. Drill into a masked case and inspect its normalization timeline. There was no outreach.
2. **1–2 minutes** — Stop the offline backend. Start `bun run demo:portal` for the independent local HTTP carrier, API and worker. Use the second snippet for fresh operator and customer sessions. Open shipment suffix 1015 in ops. Use separate browser profiles. Show the greeting and send “kal subah” in chat.
3. **2–3 minutes** — Run `bun run demo:event loss 5` in the configured shell. Confirm the proposed slot with “haan”. Watch the masked operator conversation and timeline update. Show the lost response, verification and one resulting schedule. This interactive demo has its own Thursday 24 December 2026 clock. It is excluded from the benchmark.
4. **3–4 minutes** — Open case suffix 1020 and the customer link at index 10. Ask for tomorrow morning. Claim the case before confirming, send an operator reply and verify it reached the customer. The old proposal cannot authorize a write. Show STOP in a separate session or the recorded silence and takeover rows.
5. **4–5 minutes** — Open both reports. Compare the nine fixture changes across the 11 interactive checks with 224 changes in strict replay. A verified booking does not prove a delivery. The four-week targets and finance threshold are in [discovery](discovery.md).

```powershell
$links = Get-Content -Raw data/reports/showcase/invitations.json | ConvertFrom-Json
$links.ops | Set-Clipboard
# Paste into the operator browser and clear the clipboard.
Set-Clipboard -Value ''
```

```powershell
$demo = Get-Content -Raw data/reports/portal-demo.json | ConvertFrom-Json
$demo.ops | Set-Clipboard
# After opening ops, copy each customer invitation separately.
$demo.cases[5].customer | Set-Clipboard
# Use index 10 later for takeover.
```

## Hosted run when connectivity is available

This checkout has a dedicated disposable sandbox key in the root .env. In a network-enabled PowerShell 7 terminal at the project root, stop any demo backend and run the following command. It uses the existing test cluster and starts and stops it when needed. The command checks the project key, authenticates the feed, synchronizes twice and runs the English, Hinglish, Hindi and Tamil checks, address correction, prepaid, return, STOP and three web workflows. Allow several minutes for rate limiting. The run changes nine distinct test shipments if all checks pass.

```powershell
pwsh -NoProfile -File .\scripts\Run-LiveShowcase.ps1
```

Use the optional `-CheckOnly` switch for local database and key format checks without network traffic. The live path never provisions a tenant. It records a private key fingerprint after successful authentication and will refuse to change tenants mid-run. No key value is printed. Keep the ignored data/reports/showcase directory private. Use the [sandbox report](sandbox-verification.md) and [combined JSON](../reports/pilot-summary.json) to distinguish results from the fixture run. Verify that the hosted matrix is complete and each row passed. A local benchmark success alone says nothing about hosted activity.

The individual commands below use the test database and environment from the first section. They are for diagnostics before any live hook attempt. Do not run both flows in sequence. After any attempted write, check hosted.json and reconcile uncertain events before taking further action.

```powershell
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
try {
  bun run showcase:sandbox:setup -- --dedicated
  if ($LASTEXITCODE) { throw 'Check setup status' }
  foreach ($scan in 1..2) {
    bun run showcase:sandbox:sync -- --dedicated
    if ($LASTEXITCODE) { throw 'Resume sync before continuing' }
  }
} finally {
  $env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
}
```

The first page is authenticated before sync. Sync polls open NDRs in pages of 50, with up to 45 pages and 80 HTTP attempts per command. Two complete scans of a stable 2,000-event feed take 80 pages. Inspect sync.json for both passes and run sync again if partial. Selected shipments use the real feed and fresh details. Other enrichment stays queued to protect interactive quota. The adapter shares a PostgreSQL limit of 30 requests per minute per key including reads, retries and verification. The matrix has a 145-request and 15-minute bound. Allow several minutes. No outbound chat, webhook registration or voice job is needed.

The runner selects distinct, reserved sandbox AWBs and excludes the archive AWBs. It calls POST /api/eval/conversations with awb and tms_api_key, then POST /api/eval/conversations/{id}/messages with text. A matching successful write is discarded once on the English scenario when armed. The service must reconcile before reporting success. New events, exact fields, consent, suppression and verification records are checked separately. Address tests use synthetic house and landmark data with a serviceable city and pin. No payment settlement is inferred. The three web scenarios use invitation exchange, scoped customer messages, ops commands and the reminder worker. Verified hook evidence appears on the corresponding ops timeline. Raw evaluator sessions stay separate.

For an interactive hosted session, set ENABLE_LIVE_SANDBOX_TESTS to true and run `bun run showcase:portal` with Next still running. Copy the new ops and chat links from invitations.json into separate profiles. The local launcher runs the API and selected conversation recovery and reminder work together. Do not run the unrestricted polling worker alongside it. Use only synthetic replies. Compare any manual writes with a separate authenticated shipment read in the disposable tenant before citing them. Stop the command and reset the flag when done.

## Troubleshooting and shutdown

- **ENOTFOUND** before POST means no creation request was sent. Check network access to the challenge origin. An existing provision.json with no credential means issuance may have succeeded. Preserve the marker and recover with the sandbox owner before another attempt.
- Keep credential.json, invitations and logs private under data/reports/showcase. The hosted runner stops on uncertain evidence and refuses to repeat an already started matrix. Inspect the remote timeline and the execution ledger before intervention. Never retry a write under a fresh key.
- If a portal invitation expires or has already been exchanged, restart the appropriate local launcher for fresh invitations. The showcase invitations expire in 15 minutes. Use the exact 127.0.0.1 origin configured for Next.
- Stop test services with Ctrl+C, clear invitation values from the clipboard and stop the private cluster with `pg_ctl -D data/reports/showcase-pg -m fast -w stop`. Leave the existing application database and Vercel settings alone.
