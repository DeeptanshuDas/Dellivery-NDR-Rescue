import { z } from "zod";
const num = (d: number, max: number, min = 1) =>
  z.coerce.number().int().min(min).max(max).default(d);
const secret = z.string().regex(/^[\w-]{32,128}$/);
const schema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    PORT: num(3001, 65535),
    TMS_BASE_URL: z
      .literal("https://d2fx6o52qv8n2b.cloudfront.net")
      .default("https://d2fx6o52qv8n2b.cloudfront.net"),
    TMS_API_KEY: z.string().trim().min(1),
    TMS_RATE_LIMIT_PER_MINUTE: num(30, 30),
    TMS_REQUEST_TIMEOUT_MS: num(10000, 30000, 100),
    TMS_MAX_ATTEMPTS: num(5, 6),
    NDR_POLL_INTERVAL_MS: num(60000, 86400000, 10000),
    NDR_PAGE_SIZE: num(50, 50),
    WORKER_ENABLED: z.stringbool().default(true),
    WORKER_LEASE_MS: num(60000, 300000, 3000),
    ENABLE_EVAL_HOOKS: z.literal("false").optional(),
    ENABLE_LIVE_SANDBOX_TESTS: z.stringbool().default(false),
    LOG_LEVEL: z.enum(["info", "error", "silent"]).default("info"),
    OPS_TOKEN: secret,
    WEBHOOK_TOKEN: secret,
    MASTER_KEY: secret,
    TENANT_ID: z.uuid(),
  })
  .refine(
    (x) =>
      x.WORKER_LEASE_MS > 2 * x.TMS_REQUEST_TIMEOUT_MS &&
      new Set([x.OPS_TOKEN, x.WEBHOOK_TOKEN, x.MASTER_KEY, x.TMS_API_KEY])
        .size === 4,
  );
export type Config = z.infer<typeof schema>;
export function config(env = process.env) {
  const r = schema.safeParse(env);
  if (!r.success) throw Error("Invalid environment configuration");
  return r.data;
}
