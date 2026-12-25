# Phase 1 — Dellivery NDR Rescue: Discovery, NDR Ingestion & Reliable TMS Integration

## 0. Your role and mission

Act as a senior Forward Deployed Engineer and backend/platform engineer embedded with Dellivery. Implement Phase 1 in the actual repository, not merely an architecture proposal. You have five days for the overall project; this phase establishes the foundation for a multilingual delivery recovery agent. Optimize for correctness under real API failures, clear scope, maintainability, and demonstrable integration.

Dellivery ships for roughly 2,000 D2C brands; the brief states about 18% of COD orders fail on the first attempt, and each RTO costs the brand ₹150–200. The objective is to convert failed delivery attempts into verified recovery outcomes while reducing manual ops workload. These are brief-provided figures, not measured pilot results.

**Phase 1 deliverables:** a runnable Bun/TypeScript Turborepo, PostgreSQL/Prisma schema and migrations, evidence-based discovery note, validated pilot dataset tooling, NDR polling and webhook ingestion, durable job processing, robust TMS client, durable idempotent write-back primitives, audit timeline, integration/fault-injection tests, and reproducible local setup.

## 1. Execution contract

- Inspect the existing repository, AGENTS.md instructions, lockfiles, and installed tooling first. Preserve any working code. If empty, scaffold the structure below; do not initialize a second nested repository.
- Use Bun workspaces + Turborepo, strict TypeScript, PostgreSQL and Prisma. Use Hono for the API, Zod for boundaries, Pino or equivalent structured logging, and Bun Test. Do not introduce Docker as a requirement for Bun itself; an optional Docker Compose PostgreSQL service is useful.
- Respect the installed Prisma major version. If the repository already uses Prisma 8 or another newer toolchain, verify its actual schema/contract, generation and migration commands against its matching official docs. Do not mix Prisma 6/7/8 syntax, generators, adapters or commands. Use one compatible version across workspaces; pin dependencies and commit the Bun lockfile. If no version is present, choose a stable compatible version and document the choice.
- Verify supported Bun, Turbo and Prisma commands before using them. Do not fabricate package APIs or claim commands passed if not run.
- Work in ordered milestones; after each milestone run relevant tests and record completion, failures and next steps in docs/phase-1-status.md. Do not stop at a plan. Fix failing tests before proceeding where feasible.
- Do not create or publish a GitHub repository, provision arbitrary cloud services, or expose credentials without approval. The final challenge repo must be public and created after the brief unlocks. Keep pilot raw files, API keys, customer data, local DB contents and sensitive logs out of Git.
- Do not implement a full AI conversation agent, frontend, evaluation conversation hooks, reminder delivery, brand admin, real WhatsApp/voice, or production rollout in Phase 1. Create reusable boundaries for Phase 2. Do not ship fake conversation hooks in place of the real implementation.
- Never auto-reschedule, return, change address, or change payment mode merely on receipt of an NDR. Only explicitly authorized actions may invoke writes; Phase 1 live write tests must target newly created disposable sandbox shipments.
- If an external service is unavailable, implement the real adapter and a deterministic local mock, mark live testing blocked, and continue. No invented dataset counts, reason codes, API fields or test results.

## 2. Required sources and discovery

Pilot pack:
https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip

TMS sandbox and thin API docs:
https://d2fx6o52qv8n2b.cloudfront.net/

The supplied brief describes 2,000 NDR events and 300 customer conversations in English, Hindi, Hinglish and Tamil. Treat the pack as unverified until inspected.

### 2.1 Inspect the pack

1. Download the ZIP into a gitignored local directory if authorized network access exists, or accept a locally supplied copy. Use safe extraction (reject traversal, absolute paths, symlinks and excessive expansion); never execute contents.
2. Inventory actual files and formats, headers/JSON shapes, identifiers, timestamps, encodings, nulls, malformed records, duplicates and language labels.
3. Read the client brief and messy kickoff transcript. Separate stakeholder statements, verified constraints, assumptions, conflicting requirements and open questions. Capture evidence by filename and line/section, without copying raw PII.
4. Determine the actual NDR identity and reason codes; inspect whether multiple NDRs share an AWB; identify any brand/tenant relationship. Determine whether sample conversations have gold outcomes or need annotation.
5. Write a streaming or bounded-memory dataset profiler with a strict record parser, row-level error accounting, and a redacted aggregate report. Do not silently drop rows. Do not feed the full raw dataset into logs or an LLM.
6. Do not treat the offline dataset as the TMS source of truth. Use a separate labeled offline fixture mode or import namespace; never trigger real writes from offline records.

Outputs:
- docs/discovery.md (maximum two pages; aim for ~600–850 words and check actual readability)
- docs/data-profile.md (aggregate observations, mappings, missing fields, discrepancies)
- docs/api-contract.md (documented vs. observed behavior, examples with fake values)
- scripts/profile-pilot.ts (accepts local path; reports counts/errors without sensitive values)
- gitignored data/pilot/ and data/reports/ directories if needed

If pack unavailable, create an explicit discovery draft with brief-only facts, a missing-evidence register and a runnable importer/profiler based on actual supported formats only; don't invent file layouts.

### 2.2 Discovery note structure

1. Stakeholders: D2C brand ops, Dellivery ops, delivery personnel, end customers, TMS owner.
2. Current workflow: failed delivery → NDR → manual outreach → decision → TMS update → next attempt or RTO. Validate against transcript.
3. Top issues and client constraints, including unclear consent, language, poor address quality, duplicate events and flaky/limited API.
4. Proposed workflow: ingestion → durable recovery case → later conversation → confirmed action → verified write-back → audit/ops.
5. In scope vs out of scope (overall pilot and Phase 1).
6. Success metrics and denominators, no invented baseline:
   - NDR-to-RTO rate = NDR-cohort shipments ultimately returned / matured NDR-cohort shipments.
   - Re-attempt success = shipments delivered after re-attempt / shipments with observed completed re-attempt outcome.
   - Contact coverage = contacted unique cases / eligible unique cases.
   - Verified resolution = confirmed terminal operational decisions with verified TMS effects / eligible cases.
   - Rescue rate = subsequently delivered NDR shipments / eligible matured NDR shipments; distinguish incremental lift from raw rescue rate vs manual-process control.
   - Track pending outcomes, right-censoring, time window, brand/reason/language segmentation; avoid calling a schedule a rescued delivery.
   - Phase 1 technical KPIs: ingestion completeness, duplicate cases/writes, rate-limit violations, retry outcomes, job lag, reconciliation lag, unverified writes, PII leakage.
7. Risks, mitigation, operational boundaries and open questions (e.g. webhook authenticity, event identity, opt-out scope, delivery cutoffs, confirmation policy, TMS idempotency retention, payment semantics).
8. Week-one rollout recommendation: shadow mode, then controlled cohort, human review, compare to manual baseline, stop automation on wrong mutations or safety incidents.

Do not report estimated savings as realized savings.

## 3. Repository layout

Use this structure as a target, adapting existing equivalents rather than duplicating them.

```text
dellivery-rescue/
├── apps/
│   └── backend/
│       ├── src/
│       │   ├── index.ts
│       │   ├── app.ts
│       │   ├── config/
│       │   ├── routes/
│       │   │   ├── health.ts
│       │   │   ├── webhooks.ts
│       │   │   ├── ndr.ts
│       │   │   └── shipments.ts
│       │   ├── middleware/
│       │   ├── ingestion/
│       │   ├── execution/
│       │   ├── workers/
│       │   └── observability/
│       └── tests/
├── packages/
│   ├── contracts/
│   │   └── src/
│   ├── database/
│   │   ├── prisma/          # adapt to installed Prisma version
│   │   └── src/
│   └── tms-client/
│       ├── src/
│       │   ├── client.ts
│       │   ├── transport.ts
│       │   ├── endpoints.ts
│       │   ├── schemas.ts
│       │   ├── rate-limiter.ts
│       │   ├── retry.ts
│       │   ├── pagination.ts
│       │   └── errors.ts
│       └── tests/
├── scripts/
├── tests/
│   ├── fixtures/           # synthetic, PII-free fixtures
│   ├── integration/
│   └── fault-injection/
├── docs/
├── .github/workflows/ci.yml
├── .env.example
├── .gitignore
├── docker-compose.yml       # optional local PostgreSQL
├── package.json
├── bun.lock
├── tsconfig.json
├── turbo.json
└── README.md
```

Keep one backend deployment by default; allow a worker-only process mode later. Do not scaffold empty frontend or agent packages merely for appearance. Dependencies flow from apps → packages; contracts must not import database or API code. Export stable package entry points, avoid deep imports/cycles. Use typed dependency injection for fetch, clock, randomness, rate limiter, DB repositories, logger and secrets provider where it improves testability.

Provide root commands for dev, build, lint, typecheck, test, test:integration, test:faults, db:generate, db:migrate, db:deploy and pilot:profile. Use actual scripts appropriate to installed versions, and run via Bun/Turbo. Configure Turbo task dependencies and avoid caching stateful DB/test tasks or secrets. Make scripts usable from the root and on Windows PowerShell without POSIX-only environment assignments.

## 4. Environment and security

Create validated configuration; fail fast on invalid critical values without printing them. Provide .env.example with placeholders only:

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/dellivery
PORT=3001
TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net
TMS_API_KEY=
TMS_RATE_LIMIT_PER_MINUTE=30
TMS_REQUEST_TIMEOUT_MS=10000
TMS_MAX_ATTEMPTS=5
NDR_POLL_INTERVAL_MS=60000
NDR_PAGE_SIZE=50
WORKER_ENABLED=true
WORKER_LEASE_MS=60000
ENABLE_LIVE_SANDBOX_TESTS=false
ENABLE_EVAL_HOOKS=false
LOG_LEVEL=info
```

Add appropriately named auth/encryption/webhook settings where necessary. Use validated sane defaults and verify lease vs request duration; renew leases during long retries. Do not raise the documented limit above 30. Use a secret reference per tenant; resolve keys server-side. If runtime tenant keys must persist, encrypt with an externally supplied key, restrict access and never log the secret. Scope all queries and uniqueness by tenant. Rate-limit identities derive from a nonreversible keyed fingerprint of the actual API key (not raw value, not tenant ID alone). If two tenants use a key they share its budget.

No raw API keys, Authorization headers, names, phone numbers, addresses, raw bodies, or full AWBs in application logs, exception messages or telemetry. Use internal identifiers or keyed pseudonyms. Store only necessary customer data, encrypt/restrict sensitive fields; use redacted structured audit metadata. If raw webhook data genuinely must persist for recovery, encrypt it, set retention controls, and restrict access; prefer minimal normalized records. Public repo uses only synthetic fixtures.

## 5. Database schema & persistence

Design Prisma models with migrations and repository methods. Match actual external fields once inspected; represent unknown external values without silently inventing enums. Use internal UUIDs, UTC timestamps, IANA Asia/Kolkata for business dates, and indexes for hot queries. Suggested models:

| Model | Required purpose and constraints |
|---|---|
| Tenant | Internal ID, external tenant reference if available, credential reference/encrypted secret; no raw key in logs |
| Brand | Tenant-scoped external ID; only when source evidence supports it; allow unknown brand |
| Shipment | Unique tenantId + awb; latest verified status, safe metadata, source version/time when available |
| NDREvent | Unique tenantId + stable source event identity; shipment FK, source reason code, mapped category, source timestamp/status |
| RescueCase | Unique tenantId + ndrEventId; shipment FK; initial NEW/QUEUED state; future conversation ownership hooks |
| IngestionReceipt | Tenant/source/event identity, processing status, attempts, safe payload digest, received time |
| SyncRun | Tenant/source, started/finished, page progress, counts, state, safe error category |
| Job | Type, tenantId, dedupe key, payload reference, status, availableAt, attempts, lease owner, lease expiry, generation/fencing token, last safe error |
| ActionExecution | Tenant + shipment + operation ID/revision, stable idempotency key, action type, immutable canonical payload (encrypted if sensitive), digest, consent/authorization reference, status, attempt metadata, verified evidence reference |
| TimelineEvent | Append-only shipment events; tenant scope, source, action/case IDs, type, safe metadata, occurredAt, recordedAt, dedupe identity |
| RateLimitReservation | Shared per-credential fingerprint/time reservation or equivalent atomic distributed rate-limiter tables |

Choose enums for internal states, e.g. Job: READY, RUNNING, RETRY_WAIT, SUCCEEDED, DEAD; Action: PENDING, IN_FLIGHT, UNKNOWN, VERIFY_PENDING, VERIFIED, FAILED_PERMANENT, NEEDS_REVIEW. A transport success is not automatically VERIFIED.

Constraints:
- Same AWB across different tenants is isolated.
- Same AWB with different genuine NDR attempts creates distinct cases.
- Duplicate delivery of same source event creates one case/job/timeline milestone.
- No hardcoded assumption of eventId until verified. Prefer provider identity. If none, use a documented canonical composite of stable source fields shared across webhook and polling; exclude mutable fields and array indexes. If ambiguous, quarantine/reconcile instead of deduping by AWB alone.
- Do not allow partial writes of event/case/outbox job. Write transactionally; external HTTP calls must occur outside DB transactions.
- Make sensitive immutable action payload readable only by executor; use digest to reject attempts to reuse keys with a different payload.
- Add indexes for tenant plus status, job availability/lease, AWB lookups and chronological timeline. Use restrictive foreign keys appropriate to audit retention.
- Use an append-only timeline through repository API and ensure evidence/status events and action state transitions commit atomically.
- No unauthenticated customer PII read endpoints.

Implement repositories and tests for unique constraints, concurrency, tenant boundaries and transaction rollback. Include safe migrations from an empty disposable database; never reset an existing database.

## 6. Actual TMS API contract (from supplied sandbox docs)

Base: https://d2fx6o52qv8n2b.cloudfront.net

Auth: Authorization: Bearer <key>. Create a sandbox key with POST /v1/sandbox/tenants and body {"name":"..."}. Store returned credential securely; do not assume response property names until observed. Limit: 30 requests/min/key; 429 with Retry-After; random 5xx.

| Method | Path | Input/behavior |
|---|---|---|
| GET | /v1/ndr | status=open or closed; page=1; per_page=50; optional awb; next_page null when finished |
| GET | /v1/shipments/{awb} | Shipment, current status and timeline |
| POST | /v1/shipments/{awb}/reattempt | {"date":"YYYY-MM-DD","slot":"morning|afternoon|evening","note":"..."} |
| POST | /v1/shipments/{awb}/address | {"line1":"...","landmark":"...","city":"...","pincode":"..."} |
| POST | /v1/shipments/{awb}/payment-mode | {"mode":"prepaid"} |
| POST | /v1/shipments/{awb}/rto | {"reason":"..."} |
| POST | /v1/shipments/{awb}/opt-out | {} |
| GET | /v1/pincodes/{pincode} | Serviceability |
| POST | /v1/webhooks | {"url":"..."}; receives ndr.created events |
| POST | /v1/sandbox/ndr | {"reason_code":"...","language":"...","customer_name":"..."} |

Shipment writes accept Idempotency-Key. Re-attempt dates are today through three days ahead inclusive in IST, excluding Sundays. Do not claim slot availability or delivery guarantees beyond documented constraints. Payment-mode change is not proof of payment.

Read current docs and compare to table before coding. Verify actual successful and error response schemas against authorized sandbox reads and disposable fixtures. Handle unknown response properties tolerantly while validating required semantics. Never blindly cast external JSON with TypeScript as. If live access fails, clearly label assumed mock fields and keep wire decoder adaptable.

## 7. TMS client implementation

Build a typed, transport-agnostic client in packages/tms-client, with an injected fetch implementation and credential provider.

Required interface (adapt exact validated return types):
```ts
interface TmsClient {
  listNdrEvents(query: NdrQuery): Promise<NdrPage>;
  iterateNdrEvents(query: NdrScanQuery): AsyncIterable<NdrEvent>;
  getShipment(awb: string): Promise<ShipmentSnapshot>;
  scheduleReattempt(awb: string, input: ReattemptInput, context: WriteContext): Promise<WriteReceipt>;
  updateAddress(awb: string, input: AddressInput, context: WriteContext): Promise<WriteReceipt>;
  switchToPrepaid(awb: string, context: WriteContext): Promise<WriteReceipt>;
  confirmRto(awb: string, input: RtoInput, context: WriteContext): Promise<WriteReceipt>;
  optOut(awb: string, context: WriteContext): Promise<WriteReceipt>;
  checkPincode(pincode: string): Promise<PincodeServiceability>;
  registerWebhook(url: string): Promise<WebhookRegistration>;
}
interface WriteContext {
  idempotencyKey: string;
  operationId: string;
}
```

Also implement explicit sandbox-only provisioning utilities for tenant and test NDR creation. No automatic provisioning in application bootstrap or CI. Do not blindly retry provisioning/webhook registration POSTs unless their idempotency or safe reconciliation is established.

### 7.1 HTTP transport

- URL encode AWB/path values, construct URLs with URL/URLSearchParams, use fixed allowlisted base URL configuration (local fake server allowed for tests). Prevent SSRF; no arbitrary customer-supplied base URL.
- Set bounded timeout via AbortController and release resources. Bound response size and validate content. Distinguish network errors, timeout, 429, retryable server errors, auth errors, validation, not found, conflict and protocol/schema errors.
- Return typed errors with safe metadata (status, endpoint template, category, retryable flag); redact raw bodies and headers.
- No arbitrary redirect to another host with credentials. Handle malformed JSON, non-JSON error bodies, and error responses with sensible diagnostics.
- Handle cancellation without silently claiming failure or success for a write already dispatched.
- Never surface raw transport errors to future LLM/customer channels.

### 7.2 Shared rate limiting

Implement a per-credential rolling 60-second limiter shared by every poll, worker, verification read, admin tool and eventually eval call. Use a PostgreSQL-backed atomic reservation with a transaction/advisory lock or equivalent; a process-local limiter alone is not sufficient if multiple processes use one API key. Use DB time across processes, keep reservation timestamps, atomically prune expired ones, reserve at most 30 attempts in any 60-second window, and compute next permitted time. Acquire a fresh permit for every retry and reconciliation request. Do not hold a DB transaction while waiting or sending HTTP. Respect a persisted shared Retry-After cooldown for 429 (seconds or HTTP-date); if absent, use backoff. Cancel or defer requests whose deadline cannot accommodate waits.

Provide bounded per-key and global concurrency; give interactive/verification jobs priority over background scans without permanent starvation. Report queue age and remaining budget in aggregate only. Rate limit failures are retryable; do not spin. Unit-test the 31st request, boundary, multiple keys, same key across tenants, and parallel clients.

### 7.3 Retry policy

Use capped exponential backoff with jitter and an injected clock/random source, e.g. full jitter in [0,min(30s,500ms * 2^(attempt-1))]; respect server Retry-After as a minimum even when greater than backoff cap. Set total attempt and operation time budgets. Interpret max attempts consistently (includes initial call). Do not retry 400/401/403/404/422 by default. Investigate 409 and use reconciliation if applicable. Retry 429, 5xx and transient transport failures; for writes only under a durable stable idempotency key and identical request. Do not retry malformed successful write responses as though nothing happened; mark unknown and reconcile.

If budget exhausted, reads return typed retry exhaustion; durable write jobs enter UNKNOWN/VERIFY_PENDING or NEEDS_REVIEW, not automatically FAILED if request might have succeeded. Distinguish per-request attempts from durable job attempts to prevent infinite nested retry amplification.

### 7.4 Pagination

Use next_page from validated response instead of guessing total pages. Iterate sequentially per scan, enforce positive sane page sizes, detect repeated/cyclic pages and invalid cursors, and impose an upper bound with explicit incomplete status rather than falsely reporting complete. Persist progress only after saving a page's events; on restart use safe full replay if pages are mutable. Poll open events regularly and reconcile closed events as needed; do not infer closure solely from absence on one page. Overlap scans safely because items can change during pagination. Prevent overlapping polling for same tenant/filter using durable lease. Avoid N+1 enrichment: only fetch shipment if needed, reuse recent safe snapshots where appropriate, and use budget-aware jobs. Handle partial runs without losing previously received events.

## 8. NDR ingestion pipeline

```mermaid
flowchart TD
  A[TMS webhook] --> C[Validate and resolve tenant]
  B[Scheduled paginated polling] --> C
  C --> D[Normalize event and stable identity]
  D --> E[Atomic event, case, receipt and job persistence]
  E --> F[Durable enrichment worker]
  F --> G[Fetch real shipment and verify identity]
  G --> H[Update snapshot and append timeline]
  H --> I[Case ready for Phase 2]
  F --> J[Retry or quarantine]
```

Implement:
- receiveWebhook(), normalizeNdrEvent(), resolveEventIdentity(), ingestNdrEvent(), syncOpenNdrs(), reconcileClosedNdrs(), enrichShipment(), claimJob(), completeJob(), failOrDeferJob(), recoverExpiredLease().
- One ingestion service shared by webhook, polling and tests. Never implement divergent dedupe rules.
- Webhook registration uses documented endpoint. Verify signature/auth support from actual docs. Do not invent a signature header. If sandbox lacks signatures, use a high-entropy tenant-specific opaque webhook route token (never log it), HTTPS, request size limits, rate limits, and independently re-read NDR/shipment from the tenant's TMS using trusted credentials before any actionable case. Reject unknown tokens; don't trust tenant fields from inbound body. Document residual risk and production signature/mTLS requirement.
- Webhook must acknowledge 2xx only after durable receipt/job persistence for a valid accepted event; keep HTTP request short, defer fetch to enrichment worker. Invalid schema → appropriate 4xx; temporary persistence failure → 5xx. For a repeated event return successful duplicate acknowledgement without side effects. If identity needs verification, receipt uniquely tracked then canonical dedupe on verified source event.
- Webhook payload is untrusted signal; verify against TMS, handle eventual consistency with delayed retries, quarantine mismatches. Do not open a customer contact based on unverified webhook.
- Polling ingests canonical TMS pages, stores checkpoint counts, deduplicates with webhooks and never creates duplicate cases. Treat unknown reasons as UNKNOWN and keep raw external code safely.
- Existing closed event or terminal shipment must not become an active outreach case; record status and cancel unstarted relevant work. Do not let stale polling data overwrite newer verified state; if source has no reliable version/time, re-fetch canonical state before transition.
- Durable jobs use lease/claim transaction (e.g. PostgreSQL FOR UPDATE SKIP LOCKED), ownership fencing/generation, bounded attempts, lease renewal, retryAt, dead-letter state and safe manual replay. Unique dedupe key for logical jobs; recover expired leases after restart. Avoid external IO in DB transactions; stale worker cannot commit job completion. Job execution may be at-least-once; effects must dedupe.
- READY_FOR_CONVERSATION only after trusted NDR and shipment enrichment/eligibility. No actual outreach in Phase 1.

## 9. Durable idempotent write-back foundation

Implement fully testable action execution primitives now; actual conversation-driven authorization arrives Phase 2. Do not expose a public arbitrary write endpoint. Create internal application service requiring trusted authorization evidence and canonical validated parameters. Provide only guarded sandbox test helper for a newly created fixture shipment; opts in explicitly and preserves one operation ID across retries.

### 9.1 Validation boundaries

- Reattempt: valid ISO calendar date (not JS autocorrect), Asia/Kolkata date today..+3 inclusive, not Sunday, supported slot, bounded note. Inject clock. Recheck date and shipment eligibility before first dispatch; if already dispatched, reconcile before any expiration decision.
- Address: required fields as documented, six-digit Indian pincode, bounded string lengths, no silent replacement of unspecified fields. Check serviceability through TMS where applicable; unavailable check is not a pass. Never infer address content. Do not promise that serviceability ensures a guaranteed delivery.
- Prepaid: fixed supported mode only; explicit authorization; no claim of payment completion.
- RTO: explicit authorized refusal/return reason, not inferred from no reply.
- Opt-out: future deterministic STOP pathway; record local suppression immediately when implemented, then sync durable TMS opt-out. Phase 1 provides transport and action primitive only.

### 9.2 Ledger protocol

1. Receive a trusted operationId, tenantId, shipmentId, action type, authorization reference and revision; reject missing/mismatched authorization.
2. Validate canonical payload, serialize deterministically, hash payload, and persist one ActionExecution + job + timeline record in a DB transaction before dispatch.
3. Generate once and store stable Idempotency-Key, e.g. SHA-256 over tenant + operationId + type + revision. Use unique constraints on logical operation and key. Repeated enqueue of same operation returns original ledger record; different payload with same operation/revision is conflict.
4. Claim with fencing and serialize mutually conflicting mutations per tenant/AWB. If a previous operation remains ambiguous, block contradictory operations pending reconciliation.
5. Send request using same key and exact frozen body for every attempt. Mark IN_FLIGHT before external send; crash after dispatch is unknown, not safe to treat as never sent.
6. On acknowledged response, obtain shipment/timeline evidence when required for verification; success reply with insufficient evidence is VERIFY_PENDING.
7. On timeout, lost response, 5xx, malformed success, or crash after dispatch, reconcile via GET shipment/timeline. Match the exact intended operation: operation ID/idempotency reference if exposed, or uniquely attributable new timeline evidence and target values after the recorded baseline. Identical state from an earlier unrelated action is not sufficient proof. If exact attribution cannot be established, retry with the same key/body within documented safe conditions, or mark NEEDS_REVIEW. Do not invent provider evidence.
8. If the service does not document idempotency retention, bound automatic retries conservatively, record assumption, and escalate after uncertainty budget; never generate a new key to resolve unknown outcome.
9. Persist terminal VERIFIED state and redacted evidence/timeline atomically. Permanent rejection only if known no effect, otherwise review. If superseded by changed customer preference later, new revision, fresh authorization, new key only after prior uncertain write is reconciled.
10. Recover expired IN_FLIGHT jobs as UNKNOWN/VERIFY_PENDING and proceed safely. Persist each sub-action separately for future multi-action plans (address then reattempt); retry only incomplete steps; no automatic rollback that creates unintended writes.

Implement functions createAuthorizedAction(), executeAction(), reconcileAction(), verifyAction(), recoverUncertainActions(), recordTimelineEvent(). Add a stable state machine and document invariants, local outbox/remote idempotency distinction, and residual integration limits. Exactly-once distributed delivery is not guaranteed; demonstrate effectively-once logical effects with supported provider idempotency.

## 10. Backend HTTP endpoints (Phase 1)

Use Hono, typed Zod validation, body limits, standardized error shape with request ID, and auth. Tenant must be resolved from trusted auth/config rather than user-supplied tenantId.

| Route | Purpose |
|---|---|
| GET /health/live | process alive, no credentials |
| GET /health/ready | DB and configuration readiness; do not spend TMS requests on every probe |
| POST /api/webhooks/tms/:opaqueToken | validated webhook acceptance; redact path token |
| POST /api/ndr/sync | authenticated ops/dev request to enqueue tenant-scoped sync; 202 + run ID |
| GET /api/ndr | authenticated redacted paginated list with status/reason filters |
| GET /api/ndr/:id | authenticated redacted case/event view |
| GET /api/shipments/:awb/timeline | authenticated tenant-scoped timeline, stable pagination and redaction |
| GET /api/sync-runs/:id | authenticated sync status and safe aggregate counts |

Future Phase 2 exact reserved endpoints (document only; not fake implemented):
- POST /api/eval/conversations with {"awb","tms_api_key"} → {"conversation_id","messages":[{"text"}]}.
- POST /api/eval/conversations/{id}/messages with {"text"} → {"messages":[{"text"}]} after required real write-back.
- Enable only via ENABLE_EVAL_HOOKS; supplied key is isolated, never logged. Future endpoint uses same ingestion, state and execution services.

Use dev-only configured ops token if needed for Phase 1, require valid authentication outside isolated local tests, do not expose DB dump or secrets. Validate route filters and page bounds. Set CORS allowlist, secure error handling and graceful shutdown (stop claiming jobs, drain or allow leases to expire). Keep server boot separate from app for in-process testing.

## 11. Observability and audit

Structured redacted logs with correlation IDs, job/action IDs, pseudonymous tenant/shipment IDs, endpoint templates, attempt number, elapsed time and outcome category. Include safe process metrics and repository aggregate counters:
- ndr_received, ndr_unique, ndr_duplicates, ndr_quarantined, sync_pages, sync_failures, ingestion_lag
- tms_requests, retries, 429, 5xx, timeouts, permit_wait_ms (avoid uncontrolled metric label cardinality)
- queue_depth, oldest_pending_job_age, dead_jobs, expired_leases
- action_attempts, verified_actions, unknown_actions, needs_review, reconciliation_duration
- audit events for received, duplicate (aggregate/receipt), normalized, enrichment, case-ready, action-created, attempted, retry, unknown, verified, rejected.

No raw PII in metrics or logs. Use synthetic PII canaries to test redaction, including nested errors and request logging. Capture business and source timestamps without treating them as same. Add docs/runbook.md with how to inspect a stalled sync, dead job, rate limit incident, unknown write, duplicate webhook, and credential rotation; never recommend blindly resetting action IDs or deleting ledger rows.

## 12. Testing strategy — mandatory

Build a deterministic local fake TMS server with synthetic data, seeded faults, injectable clock and request recorder. Emulate pagination, per-key limits, Retry-After, known errors, stable idempotency keys, successful writes followed by dropped response, timeline evidence, and stale snapshots. Keep fake implementation isolated from production. Verify behavior against real sandbox only with explicit opt-in. Default CI must not require network credentials.

| Test | Required proof |
|---|---|
| Multi-page scans | 2,000 synthetic events at page size 50 → all 40 pages, all unique persisted (assuming test fixture exact size) |
| Empty page / invalid next_page | Correct termination or explicit incomplete/error; no silent success |
| Duplicate webhook | Concurrent copies → one source event/case/job |
| Poll/webhook race | Both sources → one canonical case |
| Multiple NDRs same AWB | Distinct events produce distinct cases |
| Tenant isolation | Same AWB and events in different tenants never collide/read across boundaries |
| Transaction failure | No orphaned event or job; retry safely |
| Overlapping polls | Lease prevents duplicate scan execution |
| Worker crash | Expired leased job recovered; stale completion fenced out |
| 429 Retry-After | No immediate retry; shared cooldown across callers |
| 30/minute | 31st attempt waits; concurrent instances share same budget |
| 500 then 200 | Both reads and authorized writes follow bounded retry policy |
| 400/401/403 | No unsafe retries; appropriate safe failure |
| Dropped write response | Mock commits then times out; one remote mutation, one logical ledger record; stable key |
| Crash after remote write | Restart with persisted record; reconcile without duplicate effect |
| Duplicate action and changed payload | Repeat same operation deduped, mismatched payload rejected |
| Stale timeline | Old same-state record does not falsely verify new action |
| Unverifiable write | NEEDS_REVIEW, never false success |
| Partial action sequence | Verified address not repeated after later reattempt failure |
| Slot/date rules | IST midnight boundary, Sunday, past/future, invalid leap/calendar dates |
| Pincode | Format, serviceability, service unavailable |
| PII and secrets | Canary values absent from logs/telemetry, including errors |
| Webhook security | Invalid token/payload rejected, unverified source not eligible |
| Auth/API hygiene | Unauthorized routes blocked, invalid queries rejected |

For rate limits and 2,000-event scenario use injected time or appropriately controlled clock rather than real multi-minute sleeps. Test real PostgreSQL concurrency and unique constraints with disposable DB; mocks alone cannot prove database semantics. Include integration tests for actual HTTP routes and durable worker. Use a separate database for tests, safety-check DATABASE_URL and refuse destructive test operations on non-test DB.

### Optional live sandbox smoke (explicit opt-in only)

1. Confirm sandbox host and disposable tenant/key; provision only if user authorizes it.
2. Inspect actual schemas with harmless GET; list paginated NDRs and fetch one shipment.
3. Create fresh synthetic test NDR with verified valid reason/language when authorized; use synthetic name. Do not mutate existing shipments.
4. Exercise one validated write on disposable AWB using a stable key; verify shipment/timeline, re-submit identical write/key and inspect whether duplicate effect is prevented (only if sandbox docs/permissions support the test).
5. Optionally test serviceability and webhook registration against a controlled HTTPS callback; no public tunnel without approval.
6. Record redacted observed evidence, request count, limitation and remaining uncertainty in docs/api-contract.md and docs/phase-1-status.md. Never claim fault injection was observed live if only simulated.

## 13. Execution milestones (ordered)

### A — Discovery and scaffolding
- Inspect repository and sources, produce discovery draft, data profiler, API contract.
- Initialize/repair Bun workspaces/Turbo, packages, TypeScript settings, backend health, validated config, scripts, README.
- Gate: install, typecheck, build and health tests pass; discovery evidence/unknowns explicit.

### B — Persistence
- Create Prisma models, migration(s), repositories, unique constraints, transactional outbox/job ledger, test DB setup.
- Gate: clean database migration, query smoke, concurrency/rollback tests.

### C — TMS adapter
- Build strict schemas, typed transport, shared rate limiter, retry and pagination, documented read/write methods.
- Gate: fake API contract suite, retry and rate limit/pagination tests; live read smoke if available and authorized.

### D — NDR ingestion
- Implement shared normalize/dedupe service, webhook receipt, poll and enrichment, durable workers, redacted timeline.
- Gate: webhook/poll race, tenant isolation, recovery, readiness/timeline and API tests.

### E — Write-back reliability
- Implement ledger, immutable payload, stable idempotency key, validated execution and reconciliation, audit.
- Gate: lost response, crash recovery, conflicting revision, stale evidence and partial action tests.

### F — Engineering closure
- Add CI for Bun install (frozen lockfile), Prisma generation/migrations against test Postgres, lint, typecheck, unit/integration/fault tests and build.
- Add setup and troubleshooting instructions, including environment validation, startup on Windows/Bun, test modes and sample safe curl requests.
- Run full checks, inspect git diff for secrets/customer data, complete docs/phase-1-status.md and update README with actual commands/results.
- Do not implement Phase 2 features before gates are met. Record blockers and next milestone rather than disguising missing integration.

## 14. Definition of done

- [ ] One functioning lean Turborepo with Bun, strict TS, Prisma/PostgreSQL, reproducible lockfile and compatible package versions.
- [ ] Discovery note ≤2 pages, distinguishes confirmed findings and assumptions, metrics with denominators.
- [ ] Pilot profiling is runnable and reports actual counts or explicit access blocker.
- [ ] Database migrations, repository tests, tenant scoping, durable jobs and action ledger.
- [ ] Live API adapter implements documented endpoints with validated schemas, pagination, bounded retries, per-key shared rate limiter and redacted errors.
- [ ] NDR webhook + poll ingest into same service, durable receipt, canonical deduplication, verified enrichment, case-ready state and timeline.
- [ ] Persisted stable idempotency keys, immutable payload, safe ambiguous-outcome reconciliation and restart recovery.
- [ ] Mock fault tests demonstrate no duplicate reschedule under commit-then-lost-response and crash.
- [ ] Authenticated redacted Phase 1 API routes, health endpoints, logs, runbook.
- [ ] CI + local setup + tests + evidence for live smoke or explicit reason it was not run.
- [ ] No PII/API keys in Git, no fake success or unsafe shipment mutations.
- [ ] Phase 2 interfaces and exact mandatory evaluation hook contracts documented.

## 15. Final report to the developer

At the end, provide:
1. Summary of what was actually implemented, module by module.
2. Final repository tree and important files.
3. Database model and migration summary.
4. End-to-end ingestion flow and idempotent execution flow, including failure recovery.
5. Exact verified local commands and environment variables (no secret values).
6. Test report: commands executed, pass/fail/skip counts, evidence from fault scenarios, live vs simulated distinction.
7. Discovery findings based on sources read, open client questions and deviations from the brief.
8. Remaining limitations and prerequisites for Phase 2 (multilingual structured extraction, consent, opt-out, reminders and evaluation hooks).
9. Explicitly identify what cannot be considered complete and why.

Do not merely output code snippets or an extensive plan; make real repository changes, run tests and deliver a working Phase 1 foundation.
