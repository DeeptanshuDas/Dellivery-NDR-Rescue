# Phase 4 release checks

The notes for 4A through 4C describe the existing work found in the repository. The continuation below records the independent rebuild and checks on 27 December 2026.

## 4A — baseline and contracts

Tracked the synthetic NDR from apps/backend/src/ingestion/ingestion.ts through Conversations.start, accept and pump, Resolutions.persist and advance, and execution/execution.ts. Read the discovery, contract, earlier status and operations documents and inspected the Prisma migration chain. The moved execution and ingestion folders had broken relative imports and no package entry points. Restored the imports, keeping the moved files. Previously the operator bearer token covered the web routes, the customer could not authenticate independently, history was redacted and the Next app was a starter.

On Windows, used the existing Bun 1.4, Node 24 and isolated PostgreSQL 19 loopback cluster with a fresh rescue4_test database. After repair, baseline typecheck, lint, build, unit (11), integration (14), faults (18), workflows (18) and crash (13) passed. Ran bun run db:generate and bun run --cwd packages/database prisma migration plan --from 7e5cfe5e --name chat_ops. Reviewed and applied 20261226T1826_chat_ops, 32 additive operations, via bun run db:deploy. No database reset. The new contract hash begins 4ced3105.

The first browser run hit sandbox restrictions on newly installed Tailwind package junctions. Verified module loading and ran Next on loopback in the normal user context.

The first Playwright slice passed with separate 360px customer and desktop operator browser contexts. One greeting, one inbound, one reply and one reminder cycle survived reload. Initial polling visibility was 956 ms.

## 4B — customer chat

Six browser scenarios passed after correcting the Tamil fixture selection. The first fixture was an address issue and correctly required an address before rescheduling. Tested four scripts/languages, date rejection, pincode serviceability, IME composition, Shift+Enter, STOP, lost acknowledgement and idempotent retry. The worker and HTTP provider run separately with PostgreSQL writes. The browser never receives an evaluator or TMS credential.

## 4C — live queue

The first SSE run took 26.9 seconds to update. A direct versus proxied response probe isolated Next compression buffering. After disabling it, the dual-context test recorded 378 ms. Fixed option lists incorrectly narrowed by lookup and same-document invitation refresh. Queue search, pagination, empty state, offline replay with unknown cursor, expired/revoked grants, cross-conversation and audience denial and the two-window slice passed. Queue uses stable NDR occurrence and ID ordering and defers changed membership until accepted.

## 4D - investigation and ownership

Rechecked the full prompt against the working tree. The prior chat, queue, assignment, event stream and investigation code was already present. The Performance link was incomplete, the root lint gate reported 21 unformatted files and the web lint gate flagged the proxy variable. The initial two-context test with the existing Next build took 446 ms. The three takeover scenarios passed. The continuation adds safe proposal handback after corrections, guards reply IDs after a failed acknowledgement, improves attempt scoping and links confirmation evidence to the masked transcript. Checked concurrent claims during generation, supervisor transfer, STOP under assignment, uncertain dispatch with continued verification and fresh customer consent. No evaluator payload or authentication changes.

## 4E - outcomes and metrics

The new filtered PostgreSQL query and the queue share the same repeatable-read snapshot. The four-shipment test returned five contacted, three resolved, one rescue and one completed return out of four mature shipments, with a ten-minute median. Duplicate verification and delivery did not change any measure. Empty, late, measured-zero, IST midnight and identical-AWB tenant checks passed. The dashboard responds to a new observation by invalidating its snapshot. A portal read command can refresh timestamped carrier outcomes after the initial ingestion.

## 4F - verification

Tested with Bun 1.4.0, Node 24.18.0, PostgreSQL 19 and Chrome 159 on Windows. Migrated a disposable database on 127.0.0.1 port 56439 and exercised the upgrade in a second new database. See the [walkthrough](phase-4-demo.md) for the commands, substituting this port for 5432. No existing database was reset.

A publication test initially stalled on the tenant row lock while another transaction held an uncommitted foreign key. FOR NO KEY UPDATE now serializes publishers while allowing the referencing insert. The reversed-commit test subsequently passed. Offline recovery now explicitly reconnects on the browser online event. The duplicated invitation test waits for the fragment exchange before refreshing. A Windows Playwright shutdown hang led to explicit local process management. The crash test previously selected an arbitrary row when a verified address and a pending reattempt coexisted. It now identifies both actions and asserts their individual states.

### Changes in this continuation

- Root tooling and docs in package.json, turbo.json, .env.example, .github/workflows/ci.yml, README.md, docs/metrics.md, docs/phase-4-api.md, docs/phase-4-demo.md and docs/phase-4-status.md.
- Backend in apps/backend/src/index.ts, ingestion/{ingestion,outcomes}.ts, execution/execution.ts, orchestration/{conversation,operations}.ts and portal/{cases,commands,events,investigation,metrics,routes}.ts. Formatting also covered app.ts, portal/session.ts, packages/database/src/conversations.ts and scripts/backfill.ts.
- Shared types and web date policy in packages/contracts/src/{index,portal}.ts and packages/agent/src/planner.ts. Server-side invitations and outcome reads in scripts/portal.ts.
- Next configuration and app screens in apps/web/next.config.js, app/{ui,layout,page}.tsx, app/globals.css, app/chat/[id]/page.tsx and app/ops/{detail,queue,page,metrics/page,cases/[id]/page}.tsx.
- Tests in tests/integration/{metrics,portal}.test.ts, tests/crash/restart.test.ts and tests/e2e/{access,chat,continuity,performance,proposals,queue,recovery,slice,takeover}.spec.ts with browser.ts, demo.ts, demo-event.ts, run.ts and playwright.config.ts.

### Scope of the evidence

All outcomes here use isolated tenants, deterministic local language processing and the independent loopback carrier ledger. Operational credentials were not used. No external messages, authenticated live sandbox requests, hosted CI or deployment. A local observation proves the ingestion and calculation path only. Confirm upstream event names and coverage, retention, policy defaults and staff identity provisioning before deployment. The browser checks use a desktop Chrome engine with resized viewports and CSS zoom. They do not cover physical phone keyboards, every screen reader or a field network. Tablet tables scroll within their container.

### Final results

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Unit | 11 | 0 | 0 |
| Integration including evaluator and portal | 18 | 0 | 0 |
| Faults | 18 | 0 | 0 |
| Durable workflows | 18 | 0 | 0 |
| Crash recovery | 13 | 0 | 0 |
| Upgrade | 1 | 0 | 0 |
| Chrome journeys | 25 | 0 | 0 |
| Total | 104 | 0 | 0 |

The strengthened crash suite passed twice consecutively. Totals count each test once. The final browser suite completed in 1.4 minutes and released both ports. One measured click-to-visible operator update took 893 ms including browser assertion time. This is a local sample, not a latency guarantee. The restart case recorded one provider POST, one committed effect and one verified result after reload. The response-loss test deliberately prints a drop diagnostic.

Root and web type checks, both lint gates, backend Turbo build, production Next build and Git whitespace validation passed. Checked layouts at 360 × 740, 768 × 960 and 1440 × 960, plus a chat zoom check at 200%. Six redacted screenshots are available in the ignored data/reports directory. Both synthetic demo event commands ran successfully. The test cluster was shut down after verification.
