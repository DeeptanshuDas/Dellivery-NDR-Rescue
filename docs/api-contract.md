# Sandbox contract

Read GET https://d2fx6o52qv8n2b.cloudfront.net/ once. It agrees with prompt.md §6 on all paths, request fields, Bearer auth, 30/min per key, Retry-After, flaky 5xx, Idempotency-Key and IST today through +3 excluding Sunday. The kickoff engineer additionally reports dropped webhooks and key dedupe. No documented retention, signature, status vocabulary, evidence fields or response envelopes beyond next_page. No authenticated requests, tenant provisioning or fixture mutations authorized. Treat wire response schemas as provisional until a disposable tenant smoke test.

Reserved for Phase 2 only with ENABLE_EVAL_HOOKS and isolated secrets
- POST /api/eval/conversations {"awb":"TEST1","tms_api_key":"placeholder"} → {"conversation_id":"example","messages":[{"text":"example"}]}
- POST /api/eval/conversations/{id}/messages {"text":"example"} → {"messages":[{"text":"example"}]} after required real write-back.
## Provisional wire examples

These fixture shapes are assumptions. Only the offline pack actually showed ndr_id, awb, reason_code and attempted_at. The production decoder strips extra fields and fails closed if required evidence is absent. Verify with authorized reads before enabling polling.

```json
{"items":[{"ndr_id":"N0","awb":"A0","reason_code":"ADDRESS_ISSUE","attempted_at":"2026-12-10T00:00:00Z"}],"next_page":null}
{"type":"ndr.created","data":{"ndr_id":"N0","awb":"A0"}}
{"awb":"A0","status":"NDR","timeline":[{"id":"T1","action":"reattempt","idempotency_key":"example","applied":true}]}
{"serviceable":true}
{"ok":true}
```

GET /v1/ndr supplies open or closed status through its filter. Unknown reason codes remain stored internally and appear as UNKNOWN. GET /v1/shipments/{awb} must echo the AWB. Only NDR, ndr and delivery_failed are provisionally eligible. Unknown states require review. An ambiguous status, absent evidence or older identical state cannot prove execution. Payment-mode acceptance cannot prove payment.

POST /v1/webhooks is assumed to return an id. POST /v1/sandbox/ndr must return both awb and ndr_id for the guarded fixture helper. Tenant creation returns an unexamined JSON object to a trusted caller only. Do not print it. Neither provisioning nor webhook registration retries automatically. No authenticated responses or errors have been observed. All simulated faults, dates, keys and evidence in tests are synthetic.
