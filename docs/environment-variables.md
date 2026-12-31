# DeliveryRescue configuration

Use the root [.env.example](../.env.example) as a template. Never publish secrets or use a NEXT_PUBLIC_ prefix. The [validator](../apps/backend/src/config.ts) checks the backend at runtime. No credentials are required by the public static page. Scope secrets to the backend and trusted worker wherever possible.

| Variable | Purpose and default |
| --- | --- |
| DATABASE_URL | Supabase transaction pooler on port 6543 with `pgbouncer=true` and verified TLS. This is the only database URL needed in Vercel Production. Use the project-specific database user and a URL-encoded password. |
| DIRECT_URL | Same Supabase database and pooler host on port 5432, without the transaction option. Used by the Prisma CLI and transactional backfill. Local test URLs take precedence over hosted settings. |
| SUPABASE_DB_PASSWORD | Optional unencoded input to `db:supabase` when a pooled URL is unavailable. Keep this value private. No extra password variable is needed when both URLs are already configured. |
| TENANT_ID | Stable UUID for operational data. Generate once with `[guid]::NewGuid()` for a new environment. It is separate from the TMS key. |
| MASTER_KEY | Stable encryption and HMAC secret shared by all replicas and workers. Losing it prevents recovery of existing encrypted state. |
| OPS_TOKEN | Operator bearer for privileged API calls, distinct from portal sessions. |
| WEBHOOK_TOKEN | Opaque secret in the TMS webhook URL. Restrict access to edge logs containing request paths. |
| TMS_API_KEY, TMS_BASE_URL | Existing dedicated sandbox credential and fixed origin `https://d2fx6o52qv8n2b.cloudfront.net`. Evaluator hooks use the supplied key instead. |
| WEB_ORIGIN | Exact HTTPS browser origin without trailing slash. Use `https://dellivery-ndr-rescue-v5ms.vercel.app` only after verifying access to the owning project. Local fallback is `http://127.0.0.1:3000`. Explicitly set it on the invitation and smoke-test machine. |
| VERCEL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL | Platform metadata. In deployed environments a missing explicit origin uses the production hostname only in production and the deployment hostname for previews. Missing trusted metadata fails closed. |
| BACKEND_URL, PORTAL_API_ORIGIN | Vercel injects the service binding. Only use the second variable for standalone development, default `http://127.0.0.1:3001`. |
| PORT, NODE_ENV | Local Bun port 3001. Let the platform supply runtime and production mode. Do not force a production port. |
| TMS_RATE_LIMIT_PER_MINUTE, TMS_REQUEST_TIMEOUT_MS, TMS_MAX_ATTEMPTS | 30 per key, 10000 ms, 5. All clients sharing the database and master use one rolling window. |
| NDR_PAGE_SIZE, NDR_POLL_INTERVAL_MS | 50 records per page and 60000 ms between scan requests. |
| WORKER_ENABLED, WORKER_CONCURRENCY | True and 4. Readiness requires a fresh worker when enabled. The explicit worker command always starts the worker. |
| WORKER_POLL_MS, WORKER_RECOVERY_MS, WORKER_DRAIN_MS, WORKER_LEASE_MS | 1000, 15000, 15000 and 60000. Lease must exceed twice the TMS timeout. |
| REMINDER_DELAY_MINUTES, OBSERVATION_MINUTES, RESCUE_MATURITY_DAYS | 120 minutes to the one reminder, 120 more to review, 7 days for the delivery observation cohort. |
| ENABLE_EVAL_HOOKS | False by default. Enabled on the production sandbox for judging on 31 December. Preview retains its separate value. Disable after judging and redeploy to close these routes. The two public endpoints need no staff login. |
| DEMO_CHAT_ENABLED | False by default. Enable only on a dedicated sandbox for invited staff to issue scoped customer links. |
| ENABLE_LIVE_SANDBOX_TESTS | False. Enable temporarily in a trusted shell for hosted initialization and explicit live smoke. It does not disable ordinary worker traffic. |
| ALLOW_PREPAID | False. Enable only for authorized COD conversion. A link request provides no proof of payment. |
| AI_PROVIDER, AI_MODEL | local, openai or openrouter. Defaults to deterministic local extraction. Default model name gpt-4.1-mini. Set a provider-qualified slug for OpenRouter. |
| AI_API_KEY, OPENROUTER_API_KEY | Required for the selected remote provider only. OpenRouter accepts its own key or the generic key. |
| AI_TIMEOUT_MS, AI_MAX_ATTEMPTS, AI_MAX_INPUT_CHARS, CONVERSATION_TURN_TIMEOUT_MS | 15000, 2, 12000, 60000. A timeout does not prove a write failed. |
| LOG_LEVEL | info, error or silent. Use request IDs and masked diagnostics. |
| ENABLE_PAID_EVAL, ENABLE_MASKED_PILOT_MODEL, EVAL_PROVIDER, EVAL_MODEL_KEY, EVAL_MODEL_NAME | Optional evaluation-only flags and model selection. Leave model evaluation off for deterministic replay. |
| SHOWCASE_DROP_ACK | False. Fault injection in the dedicated showcase runner only. |
| POSTGRES_PASSWORD | Local Compose setting only. The supplied Compose image is older than the contract requires. |

Generate each new operator, webhook and master secret separately in a private terminal with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. The validator requires 32–128 letters, digits, underscores or hyphens and distinct values. Preserve existing secrets. Do not log them. No separate voice, cron, hosted telemetry, or APP_BASE_URL setting is consumed.
