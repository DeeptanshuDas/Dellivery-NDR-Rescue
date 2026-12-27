# Browser API

The Hono routes under /api/portal precede the existing bearer-protected operator API. Phase 1 sync, ingestion, webhook and timeline routes, Phase 2 start, message and evaluation contracts, and Phase 3 worker and workflow controls retain their own authentication. The portal has no dependency on an evaluation session.

All requests use same-origin HTTPS in deployment. The backend pins WEB_ORIGIN exactly, including port. Every POST requires Origin, X-Rescue set to 1 and a JSON body. The private issue process supplies a single-use invite in a fragment. The client removes the fragment before exchanging it. Only a digest is stored. Session cookies are HttpOnly, Strict, Secure on HTTPS and scoped to /api/portal. One customer and one staff identity can be active per cookie jar. Keep operator and customer contexts separate. To revoke, update the PortalGrant session revoked timestamp by tenant and digest. Expiry is checked on each request and during streaming.

| Request | Input and result |
| --- | --- |
| POST /exchange | token and conversation UUID for customers, null conversation for staff. Issues a two-hour cookie |
| GET /chat/:id | Only that customer's visible messages, 50 at a time before exclusive sequence before, signed-in identity, state, plan revision, version, choices, IST dates and snapshot cursor |
| POST /chat/:id/messages | clientMessageId UUID, text, revision and version for choices. 202 commits input only. Retry identical input with the same ID |
| POST /ops/cases | Staff including viewers. JSON filters search (exact AWB or final four), status, reason, language, brand, owner, verification, from, to, view (mine, review, unassigned) and page (1-based, 12 per page). POST keeps shipment lookups out of access logs. Returns masked rows, choices, total and snapshot cursor |
| GET /ops/cases/:id | Staff case by rescue ID. Same sequence pagination for masked conversation |
| GET /chat/:id/events or /ops/events | Cookie plus optional cursor UUID or Last-Event-ID. Customer audience restricted to one conversation. Operators receive only their tenant |

Malformed input returns 400, missing or expired session 401, origin or permission failure 403, missing scoped resource 404, stale or conflicting commands 409, oversize request 413 and unavailable service 503. Responses are never cacheable. Never log cookies, fragments, bodies, unmasked lookups or customer messages.

## Case investigation and ownership

The case GET returns the timeline with the transcript in one snapshot. Each item carries a stable ID, occurred and recorded times, source, actor and optional operation group. Revisions expose action kind, permitted slot details, confirmation sequence, decision status, verification time, reason and attempt counts. They omit payloads and provider evidence bodies. Notes are encrypted separately. Viewers see a placeholder. Operators can reveal only the latest inbound message for an assigned case, with an audit event and automatic removal after 30 seconds in the console.

All commands below use POST under `/api/portal/ops/cases/:caseId/`. Send `version` equal to the case's ownership fence. The server derives the actor and checks the grant. Viewers cannot issue commands.

| Suffix | Body beyond version | Permission and outcome |
| --- | --- | --- |
| claim | None | Operator or supervisor. Interrupts unsent work, opens an assignment and advances the fence. Concurrent losers receive 409 and the current owner. |
| transfer | None | Supervisor. Ends the previous assignment and claims it for the supervisor. |
| messages | text, clientMessageId UUID | Assigned owner. One customer-visible web reply for each unique input ID. No carrier write. |
| notes | text, clientMessageId UUID | Assigned owner. Saves an encrypted internal note. |
| reveal | reason set to address-check or customer-dispute | Assigned owner. Audits and returns the latest customer request. |
| resume | sequence of the latest message, optional proposal containing kind and request | Assigned owner. Rechecks eligibility and unsettled writes. A proposal is validated by the planner and requires new customer confirmation. |

The proposal kinds are reattempt, address, payment-mode and rto. The browser reviews a proposal before requesting confirmation. Changing the message sequence or ownership fence invalidates the request. A corrected request after an older proposal is re-evaluated on handback without reusing consent. The slot map uses IST. Same-day morning expires at noon, afternoon at 17:00 and evening at midnight. Slot availability is checked at planning, confirmation and dispatch. These web defaults leave the evaluator calendar contract unchanged.

## Performance

The queue POST includes the scorecard alongside its page of masked rows. POST `/api/portal/ops/metrics` with the same filters returns metrics, cursor and applied filters except the private search text. The optional metric drill-down values are contacted, resolved, timed, rescued, returned and reattempt. Both queries use the same eligible cohort. See [definitions](metrics.md). The customer audience cannot request these resources.

## Streaming

Deploy the trigger SQL through bun run db:deploy. Domain changes and invalidations commit together. The first connected publisher numbers batches of already committed rows under a tenant lock. Concurrent publishers serialize without relying on transaction start time. Repeatable-read snapshots share their watermark with the data. Readers use the UUID cursor and server-side scoped publication order. Events carry eventId, cursor, aggregateId, version, type, occurredAt and an empty payload. Every new version triggers a fresh scoped snapshot. Numeric gaps can be other conversations. A missing cursor or more than 64 missed events forces a reset. For retention, purge only published rows after the chosen replay horizon.

Disable buffering and compression on the event path at the edge. Allow long-lived GETs, upstream idle timeouts above 30 seconds and pass Last-Event-ID, cookies and Origin unchanged. Next compression is disabled because it buffered small frames in testing. Use edge compression for other assets. Heartbeats run every six seconds. Stalled clients reconnect with jitter and bounded backoff and refresh the scoped snapshot while disconnected. The stream reads PostgreSQL only.
