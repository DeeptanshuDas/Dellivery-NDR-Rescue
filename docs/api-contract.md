# Sandbox contract

Verified against the [sandbox documentation](https://d2fx6o52qv8n2b.cloudfront.net/) and freshly created disposable fixtures. Bearer authentication, fixed origin, 30 attempts per key per rolling minute, Retry-After cooldown and Idempotency-Key still apply. The API does not document dedupe retention. Webhook signatures and delivery completeness remain unverified.

GET /v1/ndr uses data, page, per_page, total and next_page. Filter by status and awb. The decoder retains ndr_id, awb, reason_code, attempted_at, status and customer.preferred_language. The five pilot codes map directly to the categories in [the data profile](data-profile.md). Unknown codes fall back to UNKNOWN. There is no distinct observed not-ordered reason. Handle that statement during the conversation.

GET /v1/shipments/{awb} includes awb, status, payment_mode, address, next_attempt, opted_out and timeline. Timeline entries include at, event and detail. The live API did not echo an idempotency key. Keep sensitive details in transient memory only. GET /v1/pincodes/{pincode} returns pincode, valid and serviceable. Require serviceability before offering and dispatching address updates.

A mutation responds with shipment fields. This alone never verifies success. Compare a new timeline event against the pre-dispatch baseline, require one fresh event of the expected kind and require the following shipment evidence.

|POST suffix|New event|Required read-back|
|---|---|---|
|reattempt|REATTEMPT_SCHEDULED|Status, exact next_attempt date and slot, exact event detail including unique note|
|address|ADDRESS_UPDATED|Exact line1, city, landmark and pincode|
|payment-mode|PAYMENT_LINK_SENT|PREPAID_PENDING. Settlement unknown|
|rto|RTO_CONFIRMED|Matching status and reason detail|
|opt-out|CUSTOMER_OPTED_OUT|opted_out true|

Retain support for the original Phase 1 fixture envelopes, including items and new applied timeline events matching the exact idempotency key and kind. No generic success flag or preexisting effect proves a write. Unkeyed events cannot establish exclusive authorship if another actor independently issues an identical update. Avoid concurrent external writers. No external exactly-once guarantee.

See [evaluation](evaluation.md) for exact routes, safeguards and smoke test results.
