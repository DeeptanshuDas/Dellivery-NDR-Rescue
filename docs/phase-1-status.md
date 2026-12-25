# Phase 1 gates | 25 December 2026

A — Read the brief, kickoff, pack README and sandbox root. Frozen install, typecheck, Turbo backend build and one health test passed. Both profiles parsed without errors. Default Bun was outdated and Docker offline. Used a local Bun 1.4.0 binary and isolated PostgreSQL 19 on loopback. Next validated the contract.

B — Prisma 8.0.1 contract emit and migration plan from @empty produced 20261224T2015_foundation. Applied 51 operations covering Tenant, Shipment, NDREvent, RescueCase, IngestionReceipt, SyncRun, Job, ActionExecution, TimelineEvent and RateLimitReservation. The first integration run caught positional tenant columns. Named columns fixed it. Transaction rollback, concurrent dedupe and stale ownership fencing passed. Brand labels remain offline pending evidence of stable provider IDs. Next tested the adapter.

C — Strict typecheck and three fault tests passed with 20 assertions. Tested rolling budget, persisted cooldown, pagination, safe retries and redaction. Authenticated reads blocked by lack of an authorized disposable key. Next integrated ingestion.

D — Four integration tests and health passed. Forty pages and 2,000 distinct cases persisted. Races, closure, tenant isolation, rollback and fencing verified. Signals must match a trusted feed record. Next tested write reliability.

E — Fixed reserved SQL identifier quoting and a parameter binding error. Two unit and eight fault tests passed. Lost response and restart after remote commit each produced one provider mutation. Older or missing evidence never verified. Verified address changes survived a rejected slot. Next added CI and expanded coverage.

F — Local checks passed on Windows, Node 24.18.0, Bun 1.4.0, Turbo 2.11.17 and PostgreSQL 19. Disposable server stopped. No hosted CI run or Docker test. CI targets PostgreSQL 18.

|Command|Result|
|---|---|
|bun install --frozen-lockfile|Passed, 483 installs checked|
|bun run db:generate|Passed, same contract hash|
|bun run db:deploy and bun run db:migrate|Both up to date after clean migration|
|bun run lint and bun run typecheck|Passed|
|bun run test|2 passed, 12 assertions|
|bun run test:integration|7 passed, 30 assertions|
|bun run test:faults|12 passed, 54 assertions|
|bun run build|Backend built successfully|
|bun run pilot:profile data/pilot|2,000 events and 300 conversations, zero parsing errors|

Total 21 passed, zero failed, zero skipped. Includes real backend boot with PostgreSQL, loopback HTTP errors, injected clock, client sharing across the 31st attempt, exact repeated request bytes on 500, quarantine and partial scan recovery. Live tests are not part of this count. One public documentation GET, zero authenticated calls or mutations. Provider-specific envelopes, evidence semantics, retention and webhook authentication remain unverified. No exactly-once guarantee.

The project lacks its own .git directory. Parent ownership blocked Git status and a scoped diff. No repository creation, commit or trust changes. A local content scan of 44 deliverable files found no exact matches of eight or more characters for checked AWBs, NDR IDs, phone numbers, address lines or local .env values. This is a limited check. Keep data, local runtime binaries and database files in ignored paths.

Stop here. Before Phase 2, obtain disposable sandbox authorization, confirm the contract and bulk budget, agree consent and suppression scope and define takeover and outcome measurement. Multilingual extraction, STOP handling, reminders, chat, screens and evaluation hooks remain future work.