# Evaluation and sandbox verification

## Hook contract

Enable ENABLE_EVAL_HOOKS=true only on a controlled sandbox instance. The evaluator supplies the key and a valid open AWB. No separate Authorization header is required. Inputs below are illustrative placeholders. Send JSON over a private connection. Never put keys or conversation IDs into access logs.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"SYNTHETIC_AWB","tms_api_key":"<supplied-sandbox-key>"}
```

```json
{"conversation_id":"<opaque-uuid>","messages":[{"text":"When else can you receive your delivery?"}]}
```

```http
POST /api/eval/conversations/<opaque-uuid>/messages
Content-Type: application/json
Idempotency-Key: synthetic-transport-1

{"text":"tomorrow evening"}
```

```json
{"messages":[{"text":"Please confirm — Delivery attempt 2026-12-25 evening?"}]}
```

The date example assumes 24 December 2026 in India. Send a new turn with `{"text":"yes"}` and a different optional transport ID. A verified reply contains only that turn's result. Silent terminal turns return an empty messages array. Reuse the same optional header only for a retry of the same message. IDs expire after 24 hours. Body limit 16 KiB, text limit 4,000 characters, key length 8–256 printable non-space ASCII characters. The evaluator process limits traffic to 600 requests per minute and 60 per session per minute. TMS attempts are separately capped at 30 per minute per key. Invalid input, unauthorized key, missing event or session, ambiguity, throttling and temporary failure yield sanitized 400, 401, 404, 409, 429 or 503 responses. Multiple different open events are ambiguous.

## Phase 5 offline evaluation

See [measured outcomes](evaluation-results.md), [machine-readable aggregates](evaluation-results.json) and [local setup](release-readiness.md). Keep the already extracted, authorized UTF-8 JSONL files in ignored data/pilot. No archive is unpacked by these commands. Strict profiling found 2,000 unique events and AWBs, 300 unique conversations and zero malformed or duplicate IDs. UTC attempts span 2026-12-11T18:35:24.295Z to 2026-12-16T18:30:18.719Z. Of the events, 613 lack a preferred language. Of the conversations, 21 have no reply. See [profile](data-profile.md) for reason and language counts. No shipment-to-dialogue join is available.

From the root with a disposable loopback DATABASE_URL ending in _test, run the following.

```powershell
bun run eval:profile
bun run eval:validate
bun run eval:smoke
bun run eval:run --mode deterministic --seed 20261227 --concurrency 4 --seconds 600
bun run eval:report
bun run eval:run --mode deterministic --split held-out
bun run eval:load
```

The default source is pilot. Use --source synthetic for public fixtures. Filters are --language en, hi, hinglish or ta, --reason with a raw code, --split development, held-out or all, and --limit 1–2000. Concurrency is 1–8. The 1–3600 second budget stops admission and lets in-flight turns finish. Load always runs the synthetic feed and adds the private feed if present.

Use --resume UUID with the original options on a deterministic run. The fixture digest, seed, version and configuration must match. Completed rows are skipped and unfinished cases receive new isolated tenants. Each result checkpoint is atomically replaced. The exclusive running marker blocks concurrent use. If a hard kill leaves it behind, verify the process has stopped and start a new run or retire the stale marker privately. Report regeneration accepts --resume UUID or reads the most recent run. Never resume live calls. A nonzero exit flags missing, failed, unsafe or language-mismatched cases. The root data/reports/evaluation/UUID folder contains meta.json, rows.json, summary.json and report.md. Private artifacts stay out of Git.

### Labels and applicability

The pack README identifies gold.action as the reference. Validate its required parameters before running. Only label an additional fixture from explicit customer evidence and an independent policy decision. Record reason, language, ordered turns, expected consent, exact date offset, slot or complete address fields, and terminal behavior. Have a second reviewer adjudicate ambiguity. Keep unlabelled or disputed examples outside the scored input. The schema rejects incomplete labels. Synthetic expected intents are human-readable test specifications, with no independent human validation claimed.

Version 1 normalizes dialogue only for grouping. Normalize Unicode, punctuation, numbers and case. Cluster exact normalized sequences together. Group silent rows by reason and language. Within sorted reason/language strata assign roughly one quarter of unseen groups by seeded digest to held-out. A group reused elsewhere retains its assignment. Actual split is 202 development and 98 held-out. This is a regression partition because earlier phases saw the full pack. Paraphrased variants may cross groups.

### Scoring

The runner uses real conversation, planner, validators, PostgreSQL ledger, reminders, executor and client with an injected fixture transport. Use 24 December 2026 at 05:30 IST. The fixture supplies the reference language, city, reason and any specifically rejected pincode as a carrier condition. Prepaid is enabled for these controlled cases. Preserve source turns. Withhold a scripted confirmation when no proposal is pending. Never add consent. Empty dialogue drives two zero-delay reminder/observation ticks.

For applicable rows require the expected terminal behavior and exact committed action and fields. Address-only success remains open for scheduling. Match the independent effect body and key to the confirmed plan, evidence turn, step and verified row. For STOP require suppression, one acknowledgement and opt-out sync. Divide incorrect effect cases by every tested case. Compute all micro ratios from counts and macro means over nonempty groups. Zero denominators remain null. Intent uses exact sorted sets only where turn labels exist. Entity scoring uses normalized proposed date/slot and address, city, landmark and pin fields. A planned write alone earns no TMS credit. Check logs, redacted messages, masks and any captured model inputs for canaries. Tests separately seed names, credentials, phone and shipment references. No automated check establishes absence of all PII.

For language review give 0, 1 or 2 each for natural language and script, preserved meaning, correct details and respectful clarity. Zero means wrong, one partial and two complete. Fail any unsupported promise separately. Use two fluent reviewers and adjudicate disagreements on redacted cases. Only the automatic script and selected keyword checks ran. No model judge influenced outcomes.

Incremental case cost sums model, channel and allocated execution costs divided by processed cases. Use verified resolutions or subsequent delivered rescues for the other denominators. Local rules and local chat incur zero provider charges. Infrastructure, provider pricing, FX and production channel charges are unknown. Never equate a schedule to a delivered rescue.

### Optional model mode

Requires ENABLE_PAID_EVAL=true, EVAL_PROVIDER=openai or openrouter, EVAL_MODEL_KEY and EVAL_MODEL_NAME, plus an owner-enforced provider spend limit. Run only with explicit spend approval. Example with a maximum of eight calls and 350 output tokens per call follows.

```powershell
bun run eval:run --mode model --source synthetic --concurrency 1 --calls 8 --limit 4 --seconds 180
```

Only synthetic input is accepted. The provider is paced at most once every two seconds. The hard cap is 25 calls. usage.json records reported tokens, with missing data flagged. No currency price is inferred. The separate sandbox command uses fresh shipments only and stops new HTTP dispatches at 60 requests or five minutes. Live tests were not run for Phase 5.

## Live smoke

Explicit opt-in only. Requires migrated disposable loopback *_test PostgreSQL, outbound HTTPS to the sandbox and permission to create synthetic fixtures.

```powershell
$env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
bun scripts/live-conversations.ts --fresh-synthetic-only
```

The CLI creates a new sandbox key and five synthetic shipments. It will not accept a user AWB or use the boot API key. It starts a loopback Hono server with the hooks enabled, exercises both exact endpoints over HTTP and independently checks shipment state after each conversation. It also checks the ledger and response schema. Never run this in ordinary CI. Allow time for the shared rolling budget.

Historical Phase 2 evidence records two passing runs on 26 December 2026 IST. Each run found exactly one new matching event and one verified ledger entry per fixture for REATTEMPT_SCHEDULED, ADDRESS_UPDATED, PAYMENT_LINK_SENT, RTO_CONFIRMED and CUSTOMER_OPTED_OUT. The transport intentionally discarded the first successful reschedule response. The real TMS stored the requested date, slot and note. The endpoint recovered the success from read-back. Payment mode became PREPAID_PENDING. No payment collection or physical delivery was tested. No external AI key was used.

## Synthetic transcript excerpts

- Customer “kal shaam bhej dena” → “Confirm karein — Delivery ki koshish 2026-12-25 shaam?” → “haan” → “Delivery attempt schedule ho gaya 2026-12-25 shaam”.
- Customer “நாளை மாலை அனுப்புங்கள்” → “உறுதிப்படுத்தவும் — டெலிவரி முயற்சி 2026-12-25 மாலை?” → “ஆம்” → “டெலிவரி முயற்சி திட்டமிடப்பட்டது 2026-12-25 மாலை”.
- Customer supplies a corrected address and slot → “Please confirm — Update address, [redacted] · Delivery attempt 2026-12-25 morning?” → “yes” → “Address updated. Delivery time is unconfirmed.” This last example illustrates a rejected second step.
