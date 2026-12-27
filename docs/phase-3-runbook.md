# Durable delivery workflows

## Prepare and verify in PowerShell

Use Bun 1.4.0, Node 24, PostgreSQL 18 or 19 and the repository lockfile. Run from the workspace root. If using the binaries already present in this Windows workspace, prepend their directories in the current shell.

```powershell
$env:Path = "$PWD\data\reports\node_modules\@oven\bun-windows-x64\bin;$PWD\data\reports\node_modules\@embedded-postgres\windows-x64\native\bin;$env:Path"
bun install --frozen-lockfile
$env:DO_NOT_TRACK = "1"
$env:AI_PROVIDER = "local"
$env:ENABLE_LIVE_SANDBOX_TESTS = "false"
$env:ENABLE_EVAL_HOOKS = "false"
$env:DATABASE_URL = Read-Host "URL of empty loopback PostgreSQL database ending in _test" -MaskInput
bun run db:generate
bun run test:upgrade
bun run db:deploy
bun run typecheck
bun run lint
bun run test
bun run test:integration
bun run test:faults
bun run test:workflows
bun run test:crash
bun run demo:workflows
bun run build
```

Use PowerShell 7.1+ for MaskInput, or inject DATABASE_URL through your secret manager. An example URL shape is `postgresql://USER:PASSWORD@127.0.0.1:5432/rescue_test`. The upgrade test requires an empty public schema and applies the two earlier migrations, seeds a case, job and abandoned write, then deploys Phase 3. For a previously migrated test database skip test:upgrade. Only the synthetic test harness creates fake_posts and fake_effects. With the ignored pilot files present, run `bun run pilot:replay` in the isolated environment. No real shipment or AI credential is needed. The [remote smoke](evaluation.md) is separate, opt-in and restricted to newly created disposable fixtures.

For an existing development database, stop older workers and back up first. Use `bun run db:deploy` with the intended URL. This runs Prisma 8 migrations and scripts/backfill.ts. Check the storage hash begins 7e5cfe5e. Legacy ambiguous dispatches enter review. Inspect any orphan DEAD jobs. Never reset a shared database. A failed backfill can be re-run with the same command.

## Start services

Use a separate shell and development database. Follow the root README for tenant, independent token and master key settings. All replicas need the same master. Use a tenant-bound sandbox credential. Keep ENABLE_EVAL_HOOKS false except on isolated evaluation servers. Evaluation requests supply their own key. All workers serving those sessions need the flag enabled. With OpenRouter, use AI_PROVIDER=openrouter, an OpenRouter model slug supporting structured outputs and a private OPENROUTER_API_KEY or AI_API_KEY. The [OpenRouter API](https://openrouter.ai/docs/quickstart) origin is fixed.

```powershell
# API only, still able to join foreground chat work
$env:WORKER_ENABLED = "false"
bun apps/backend/src/index.ts
# Separate terminal, same development database and secrets
bun run worker
```

The API defaults to running workers too. The worker-only command opens no HTTP listener. Both use the same claims. Default settings are four slots, 60 s lease renewed every third, 1 s idle polling, 15 s recovery and 15 s shutdown drain. Wake times have jitter. PostgreSQL clock timestamps determine eligibility. A forced shutdown leaves unfinished jobs for lease expiry. Preserve the shared 30 requests per rolling minute per key and any longer Retry-After. Use the same credential identity across polling and conversation work. Check queue lag and worker heartbeat before adding capacity.

## Inspect without exposing customers

Use the tenant's OPS_TOKEN in a private shell on the API host. Restrict the listener to trusted operators. Never log URLs containing AWBs, tokens, transcripts or payloads. Do not paste provider bodies into incidents. The reason fields are allowlisted codes. Evidence fields are UUIDs pointing to reviewed private incident records.

```powershell
$base = "http://127.0.0.1:3001/api/workflows"
$headers = @{Authorization = "Bearer $env:OPS_TOKEN"}
Invoke-RestMethod "$base/metrics" -Headers $headers
Invoke-RestMethod "$base/pending?page=1" -Headers $headers
Invoke-RestMethod "$base/dead" -Headers $headers
Invoke-RestMethod "$base/reviews" -Headers $headers
$actions = (Invoke-RestMethod "$base/unresolved" -Headers $headers).items
$actions
$shipment = Read-Host "Internal shipment UUID"
Invoke-RestMethod "$base/shipments/$shipment/timeline" -Headers $headers
```

- **Stalled leases.** A missing heartbeat for two minutes sets worker_present false. Inspect oldest pending work, expiry and consecutive changes in generation. Check database access, clock, quota and worker logs. Restart a worker, wait for expiry and the next sweep. Never edit owner or generation. Retrying a dead hook or still-open enrichment uses POST /api/workflows/jobs/{id}/retry with reason DEPENDENCY_RESTORED or PROVIDER_RECOVERED and evidence. A failed scan can be rescheduled via POST /api/ndr/sync.
- **Unverified reattempt.** Look for a new uniquely attributable event and the exact date, slot and unique step note. Historical matches and a generic closed status are insufficient. Three inconclusive reads or the ten-minute action deadline lead to review. First resolve visibility or credential failures. Request a fresh read using the command below. It cannot send a second write. If still ambiguous, keep the guard and ask the provider for evidence.
- **Wrong schedule.** Claim the web conversation with POST /api/conversations/{id}/claim if eligible. Stop automation for that case. Preserve the key, encrypted request, evidence and attempt history. Compare the verified decision with the courier's active schedule in a restricted console. Escalate to dispatch before cutoff. Obtain a fresh authorized correction after resolving the previous effect. Never silently change the date or reverse the verified address. A resolved case needs a new operational case or provider intervention.
- **Blocked credential.** Check credential_blocked, correct the secret and verify the tenant mapping before restarting. POST /api/workflows/credentials/check with reason CREDENTIAL_FIXED and evidence. A read of an existing shipment must succeed. A changed provider account requires a separate tenant. Never rotate the master as a shortcut. Recheck ambiguous writes individually.
- **Late reminders.** The default reminder delay is 120 minutes after visibility or acceptance. OBSERVATION_MINUTES defaults to 120 more. Check the cycle, inbound sequence, suppression, case and claim history. Restart the worker and let it decide eligibility. Do not insert another message. Silence leads to NO_RESPONSE and review. Only a fresh eligible reply can reopen automation. Web notifications use PostgreSQL rescue_messages with opaque IDs, delivered at commit. Reconnect using GET /api/conversations/{id}/messages?after=0 with the last sequence, deduplicating by ID. This operator view is redacted.
- **External uncertainty.** The injected DeliveryAdapter contract requires a stable send ID. Record receipts privately. Acceptance might occur after a concurrent cancellation once handoff starts. Acknowledge that race, check the provider and never claim a retraction. If receipt lookup and dedupe are both unavailable, review manually. No live external messaging adapter is configured.

```powershell
$action = Read-Host "Reviewed internal action UUID"
$body = @{mode="recheck"; reason="DELAYED_VISIBILITY"} | ConvertTo-Json
Invoke-RestMethod "$base/actions/$action/recover" -Method Post -Headers $headers -ContentType "application/json" -Body $body
```

The same endpoint accepts retry with DEPENDENCY_RESTORED or CREDENTIAL_FIXED only for still-current unsent authorization. A prior dispatch always blocks retry. When the provider has positively established that a change did not happen, a trusted operator may submit mode not-applied, reason PROVIDER_CONFIRMED_ABSENT and the evidence UUID. The operator must validate that record. The backend validates the reference format and records it, without access to an external incident system. Never infer absence from a stale read. A later verification does not automatically reopen a conversation already under human review.

## Two reproducible demonstrations

Run `bun run demo:workflows` against the isolated migrated test database. In the loss scenario, the test calls both evaluator hooks over loopback HTTP. The fake commits, truncates the response and signals a barrier. The parent kills the worker abruptly. Its replacement reclaims the expired job and reads the new event and exact shipment state. Inspect the printed redacted timeline and POST/effect counters. Expect one of each and one verified reply. The deliberate stream interruption can print a synthetic drop diagnostic.

In the reply scenario no worker runs when outreach becomes due. A reply cancels the cycle. A new worker sees no deliverable reminder. Expect zero visible reminders. The full crash suite also proves a due reminder without a reply appears once, even across termination immediately after commit. Short delays exist only in tests.
