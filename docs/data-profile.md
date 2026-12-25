# Offline v1.1

README.md lines 3–8 describe two UTF-8 JSONL files plus client_brief.md and kickoff_transcript.md. The key-specific seed rewrites identifiers and times. Never join this offline namespace to live records. Run bun run pilot:profile data/pilot on the two files (16 MB cap per file, first ten errors by row and category, all counted).

ndr_events.jsonl has 2,000 valid rows, zero malformed or duplicate ndr_id, 2,000 distinct awb and ten brand labels. No tenant ID or open/closed field. attempted_at is ISO UTC, attempt_no integral. Preserve ndr_id even if later feeds repeat an AWB. Ignore customer, items, remarks and address for ingestion. Language preference counts hi 675, en 452, ta 260 and null 613. No top-level nulls.

sample_conversations.jsonl has 300 valid unique conversation_id, five brand labels, zero malformed, 21 empty customer_turns and gold.action with action-specific details. No shipment join. Languages en 94, hinglish 88, hi 69, ta 49. Gold supplies evaluation labels, not observed outcomes.

|Raw category|NDR|Conversation|
|---|---:|---:|
|CUSTOMER_NOT_REACHABLE|757|101|
|ADDRESS_ISSUE|462|70|
|FUTURE_DELIVERY_REQUESTED|270|47|
|CUSTOMER_REFUSED|266|45|
|COD_NOT_READY|245|37|

Map these codes directly, quarantine unsafe formats and classify other safe codes UNKNOWN.