import { z } from "zod";
const num = (d: number, max: number, min = 1) =>
  z.coerce.number().int().min(min).max(max).default(d);
const secret = z.string().regex(/^[\w-]{32,128}$/);
const schema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    PORT: num(3001, 65535),
    DEMO_CHAT_ENABLED: z.stringbool().default(false),
    WEB_ORIGIN: z
      .url()
      .refine((s) => {
        const u = new URL(s);
        return (
          s === u.origin &&
          (u.protocol === "https:" ||
            (u.protocol === "http:" &&
              ["127.0.0.1", "localhost"].includes(u.hostname)))
        );
      })
      .optional(),
    TMS_BASE_URL: z
      .literal("https://d2fx6o52qv8n2b.cloudfront.net")
      .default("https://d2fx6o52qv8n2b.cloudfront.net"),
    TMS_API_KEY: z.string().trim().min(1),
    TMS_RATE_LIMIT_PER_MINUTE: num(30, 30),
    TMS_REQUEST_TIMEOUT_MS: num(10000, 30000, 100),
    TMS_MAX_ATTEMPTS: num(5, 6),
    NDR_POLL_INTERVAL_MS: num(60000, 86400000, 10000),
    NDR_PAGE_SIZE: num(50, 50),
    WORKER_CONCURRENCY: num(4, 32),
    WORKER_POLL_MS: num(1000, 30000, 100),
    WORKER_RECOVERY_MS: num(15000, 60000, 500),
    WORKER_DRAIN_MS: num(15000, 60000, 100),
    WORKER_ENABLED: z.stringbool().default(true),
    WORKER_LEASE_MS: num(60000, 300000, 3000),
    ENABLE_EVAL_HOOKS: z
      .enum(["true", "false"])
      .default("false")
      .transform((x) => x === "true"),
    AI_PROVIDER: z.enum(["local", "openai", "openrouter"]).default("local"),
    AI_MODEL: z.string().min(1).default("gpt-4.1-mini"),
    AI_API_KEY: z.string().optional(),
    OPENROUTER_API_KEY: z.string().optional(),
    AI_TIMEOUT_MS: num(15000, 30000),
    AI_MAX_ATTEMPTS: num(2, 3),
    AI_MAX_INPUT_CHARS: num(12000, 16000, 256),
    CONVERSATION_TURN_TIMEOUT_MS: num(60000, 120000, 1000),
    OBSERVATION_MINUTES: num(120, 10080),
    REMINDER_DELAY_MINUTES: num(120, 1440),
    ALLOW_PREPAID: z
      .enum(["true", "false"])
      .default("false")
      .transform((x) => x === "true"),
    ENABLE_LIVE_SANDBOX_TESTS: z.stringbool().default(false),
    LOG_LEVEL: z.enum(["info", "error", "silent"]).default("info"),
    OPS_TOKEN: secret,
    WEBHOOK_TOKEN: secret,
    MASTER_KEY: secret,
    TENANT_ID: z.uuid(),
  })
  .refine(
    (x) =>
      (x.AI_PROVIDER !== "openai" || !!x.AI_API_KEY) &&
      (x.AI_PROVIDER !== "openrouter" ||
        !!(x.OPENROUTER_API_KEY || x.AI_API_KEY)) &&
      x.WORKER_LEASE_MS > 2 * x.TMS_REQUEST_TIMEOUT_MS &&
      new Set([x.OPS_TOKEN, x.WEBHOOK_TOKEN, x.MASTER_KEY, x.TMS_API_KEY])
        .size === 4,
  );
export type Config = z.infer<typeof schema>;
// Only trust explicit configuration and Vercel metadata, never incoming Host headers.
export function webOrigin(env = process.env) {
  if (env.WEB_ORIGIN) return env.WEB_ORIGIN;
  if (!env.VERCEL || env.VERCEL_ENV === "development") return undefined;
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : env.VERCEL_URL;
  if (host && /^[a-z0-9.-]+$/i.test(host)) return "https://" + host;
}
export function config(env = process.env) {
  const r = schema.safeParse({ ...env, WEB_ORIGIN: webOrigin(env) });
  if (!r.success)
    throw Error(
      "Invalid environment configuration: " +
        r.error.issues
          .map(
            (i) =>
              i.path.join(".") ||
              "provider keys, distinct secrets or lease duration",
          )
          .join(", "),
    );
  if (
    env.VERCEL &&
    env.VERCEL_ENV !== "development" &&
    !r.data.WEB_ORIGIN?.startsWith("https://")
  )
    throw Error("Invalid environment configuration: WEB_ORIGIN must be HTTPS");
  return r.data;
}
