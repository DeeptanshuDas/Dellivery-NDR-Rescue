# Phase 3 verification

## Baseline

On Windows with Node 24.18, the existing ignored Bun 1.4.0 and PostgreSQL 19 binaries, created a separate SCRAM loopback cluster in data/reports/p3db on port 56439 with database rescue3_test. No use of the application database. Ran bun run db:deploy (88 operations), test (10), test:integration (14), test:faults (18), typecheck, lint and build. All passed, 290 assertions. Turbo warned about Git ownership.

Reviewed AGENTS.md, bun.lock, manifests, packages/database/prisma.config.ts, both historical migrations, docs/{phase-1-status,phase-2-status,discovery,api-contract,conversation-design}.md and tests. A public GET of the sandbox root confirmed paths, rate, date rules and key support. For exact event details used the prior disposable fixture observations in docs/api-contract.md.

In apps/backend/src, ingestion.ts normalizes poll and verified webhook records into Shipment, NDREvent and RescueCase. routes/conversations.ts and channels.ts bind credentials to Conversations.start/send in orchestration/conversation.ts. This writes the encrypted opening, inbound, STOP and reply through packages/database/src/conversations.ts. orchestration/operations.ts separately inserted reminders. orchestration/resolution.ts persisted confirmation but waited for a later pump to create the action. execution.ts was the only backend TMS write caller. packages/tms-client/src/index.ts exposes wrappers, sandbox creation and registration separately. scripts/live-conversations.ts uses fresh fixtures through the hooks. Tests and offline replay use injected providers. No dashboard or voice changes.

Phase 2 reclaimed expired leases during claim, retried some 5xx inside transport, ignored corrections during execution, and scheduled reminders by conversation. One old regression expected a booking after a conflicting instruction. Phase 3 explicitly supersedes that expectation.

## Migration and authoritative state

Ran `bun run db:generate` and `bun run --cwd packages/database prisma migration plan --from 0d19162f --name durable_workflows`. Inspected the DDL and generated migration before applying it. The migration is packages/database/migrations/app/20261226T1740_durable_workflows with 29 additive operations and storage hash 7e5cfe5e94b01a1c11b2ab23a686f544adb51e868148a7842fd6e6f64275508a. The historical migration directories were left intact. No new dependencies or Turbo tasks.

| Fact | Authoritative record |
|---|---|
| Tenant scope, credential circuit and worker liveness | Tenant, encrypted eval binding, existing env resolver, heartbeat and blocked timestamp |
| Work ownership | Job dedupe, generation, owner and expiry. Failure budget is separate from claims and quota deferrals |
| Authorization and order | ResolutionPlan revision, immutable encrypted actions, confirmation turn and fence. ResolutionStep ordinal depends on all earlier verified ordinals |
| Shipment guard | Under a shipment lock, committed IN_FLIGHT, UNKNOWN, VERIFY_PENDING or NEEDS_REVIEW rows block conflicting dispatch beyond transaction end |
| Provider proof | ActionExecution key, ciphertext, keyed digest, baseline IDs, dispatch time, checks, deadline and keyed verification reference. TimelineEvent records numbered dispatches and safe outcomes |
| Reply recovery | ConversationTurn WAITING_EXECUTION joins the ledger. The next step is enqueued with address verification. Finalization commits plan, case, turn and localized reply together |
| Customer wait | CONTACTED, COLLECTING_INFORMATION and AWAITING_CONFIRMATION wait for input. Reminder.initial identifies the outreach cycle, Message.id the logical send. CustomerOptOut is authoritative immediately |
| Human intervention | Escalation.active uniquely identifies each open problem per tenant and conversation. Unresolved ledger rows and dead jobs also have dedicated operator queues |

## Gate results

Final release checks used a second upgraded database, final3_test on the isolated cluster. Counts below exclude repeated runs and the demo subset.

| Command | Passed | Failed | Skipped | Assertions |
|---|---:|---:|---:|---:|
| bun run test:upgrade | 1 | 0 | 0 | 4 |
| bun run test | 11 | 0 | 0 | 135 |
| bun run test:integration | 14 | 0 | 0 | 74 |
| bun run test:faults | 18 | 0 | 0 | 88 |
| bun run test:workflows | 18 | 0 | 0 | 103 |
| bun run test:crash | 13 | 0 | 0 | 218 |
| Total | 75 | 0 | 0 | 622 |

- **1.** Before upgrading, created a legacy case, pending enrichment job and an abandoned action. Checked preserved rows, job defaults, unchanged key and review status. A later clean rehearsal caught the new priority field leaking into legacy setup. Fixed by seeding with explicit historical columns. Repeated bun run db:deploy was up to date.
- **2.** Exercised two independent PostgreSQL pools, capacity, SKIP LOCKED, lease renewal, expiry, rollback and stale completion after a new owner's verification. Started the worker-only entry point with polling blocked and observed a heartbeat and one due reminder.
- **3.** Corrected the initial reconciliation follow-up to enter RETRY_WAIT. Updated outage fixtures for a single transport attempt per durable claim. Confirmed six successive write throttles, persisted cooldown, one eventual effect and no failure budget charge. Confirmed expired IST date, duplicate confirmations, stale matching evidence, auth circuit, partial plan and separately authorized retry. A correction while queued produced zero writes.
- **4.** Both orderings of the reply and reminder race passed, including a stalled model. Covered English, Hindi, Hinglish, Tamil, Roman Tamil, closure, STOP, human claim, late reply and external receipt loss. No-receipt/no-dedupe handoff produced one uncertain message for review.
- **5.** Both HTTP hooks ran against a separate loopback provider with durable PostgreSQL effect and attempt logs. Forced child process termination at explicit barriers and started new processes with the same database. The updated import regression verifies 30 pages before a durable quota pause and 10 more after the simulated minute, 41 requests including the 429, 2,000 distinct cases. Two keys for the same synthetic AWB produced separate credentials, actions and job histories.
- **6.** bun run lint, bun run typecheck, bun run build and bun run demo:workflows passed. The demo reran two cases with 25 assertions. Turbo warned about Git dirty hashing. Per-command safe.directory allowed scoped Git checks without changing global trust. bun run pilot:replay matched 300/300 across 499 turns, 224 verified simulated actions, 38 reviews, zero wrong or duplicate writes, bad consent, flagged leaks or promises. Replay is development-set evidence only.

## Remote effect accounting

All counts are synthetic. The external test server commits its own effects independently of worker death. HTTP attempts below count provider mutation requests only. No live writes were made.

| Interruption or fault | POSTs | Committed effects | Result |
|---|---:|---:|---|
| Confirmation before claim | 1 | 1 | Original job |
| Claim before marker | 1 | 1 | Lease reclaimed |
| Committed marker before HTTP | 1 | 1 | Read first, replay under fake guarantee |
| Successful HTTP before checkpoint | 1 | 1 | Read-back only |
| Provider committed then disconnected, worker killed | 1 | 1 | Exact new event and matching state |
| Verified address before reattempt | 2 | 2 | One address, one schedule, distinct keys |
| Final checkpoint before response | 1 | 1 | One success message |
| Lost response and delayed visibility | 1 | 1 | Deferred verification |
| First POST returns 503 without committing | 2 | 1 | Identical key and bytes |
| Provider fixture duplicate then mismatched body | 3 | 1 | Dedupe then 409 |
| Six write throttles | 7 | 1 | Same operation |
| Stale worker resumes after reclaim | 1 | 1 | Stale result discarded |
| Takeover at permit / after dispatch | 0 / 1 | 0 / 1 | No stale success message |
| STOP at permit | 1 | 1 | Opt-out only |
| Malformed success and permanently hidden write | 1 | 1 | NEEDS_REVIEW, no blind repeat |

Web restart scenarios produced one visible reminder when overdue, one total after death following insertion, and zero after a reply during downtime. Zero return decisions. Redacted lost-response timeline from the demo follows.

```text
CONFIRMED -> PENDING -> IN_FLIGHT -> DISPATCH -> UNKNOWN
-> VERIFIED -> NEW_EVENT_AND_STATE -> PLAN_VERIFIED -> RESOLVED
```

The read exposed a REATTEMPT_SCHEDULED event absent from the pre-write cursor. Its exact date, slot and unique step note matched the authorized operation and the shipment's next_attempt. That evidence avoided a second POST.

## Changed paths and boundaries

- Root package.json, .env.example, README.md, .github/workflows/ci.yml, scripts/backfill.ts. The ignored local .env now selects OpenRouter and openai/gpt-4.1-mini with the existing key.
- apps/backend/src/{app,channels,config,execution,index,ingestion,metrics}.ts, orchestration/{conversation,operations,resolution}.ts and routes/{conversations,workflows}.ts.
- packages/database/src/{index,conversations}.ts, src/prisma/contract.{prisma,json,d.ts}, the named migration and its snapshot. packages/tms-client/src/index.ts and packages/agent/src/model-provider.ts.
- tests/fake.ts, tests/faults/{actions,conversation}.test.ts, tests/integration/{eval,ingest}.test.ts, tests/unit/openrouter.test.ts, tests/{migration,workflows,crash} and docs/{runbook,phase-3-runbook,phase-3-status}.md.

The [sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) documents key support without a retention window. The fake explicitly guarantees ten minutes. Production replay after ambiguous dispatch defaults off. No inference of rejection from absence. Preexisting target state is a no-write review, never a newly credited effect. Unkeyed events cannot prove exclusive authorship against identical concurrent changes outside this system. No settlement, physical return, rescue or savings inferred from a plan. Business outcome metrics are withheld pending observed delivery and a non-synthetic cohort.

No hosted CI run, live AI request, authenticated sandbox mutation, external channel rollout or deployment. OpenRouter used an injected HTTP response. Real external channels need a configured DeliveryAdapter and tested receipt guarantees. Human evidence references need operational verification. Phase 4 was not started. Future integration includes the operator UI, live channel wiring and observed delivery tracking. See the [runbook](phase-3-runbook.md).
