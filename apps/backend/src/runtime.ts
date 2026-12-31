import { readiness, usage } from "./diagnostics";
import { Channels } from "./channels";
import { openai, openrouter } from "rescue-agent";
import { Requests } from "./metrics";
import { app } from "./app";
import { config } from "./config";
import { Database, limiter } from "database";
import { Client } from "tms-client";
import { Pipeline } from "./ingestion/ingestion";
import { recoverExpiredJobs } from "database";
import { remind } from "./orchestration/operations";
import { Executor } from "./execution";

export function createRuntime() {
  const controller = new AbortController();
  const env = config(),
    db = new Database({
      connectionString: env.DATABASE_URL,
      max: process.env.VERCEL ? 5 : 12,
      connectionTimeoutMillis: 5000,
      statement_timeout: 15000,
      query_timeout: 18000,
    });
  const log = (x: object) => {
    if (env.LOG_LEVEL === "info") console.log(JSON.stringify(x));
  };

  const t = env.TENANT_ID;
  const check = () => readiness(db, t, env.WORKER_ENABLED);
  async function initializeTenant() {
    await db.query(
      'insert into "Tenant"(id,credential) values($1,$2) on conflict do nothing',
      [t, "env:TMS_API_KEY"],
    );
    // A stale heartbeat must not prevent the recovering worker itself from starting.
    if (
      !(
        await db.query('select 1 from "Tenant" where id=$1 and credential=$2', [
          t,
          "env:TMS_API_KEY",
        ])
      ).rowCount
    )
      throw Error("CONFIG");
  }
  const requests = new Requests();
  requests.counts.remaining_budget = env.TMS_RATE_LIMIT_PER_MINUTE;
  const client = new Client({
    secret: () => env.TMS_API_KEY,
    signal: controller.signal,
    master: env.MASTER_KEY,
    permit: limiter(
      db,
      env.TMS_RATE_LIMIT_PER_MINUTE,
      undefined,
      (left) => (requests.counts.remaining_budget = left),
    ),
    max: env.TMS_MAX_ATTEMPTS,
    timeout: env.TMS_REQUEST_TIMEOUT_MS,
    log: (x) => {
      requests.observe(x);
      log(x);
    },
  });
  const p = new Pipeline(
    db,
    t,
    client,
    env.MASTER_KEY,
    env.WORKER_LEASE_MS,
    env.NDR_PAGE_SIZE,
    log,
  );
  const channels = new Channels(
    db,
    env.MASTER_KEY,
    env.ENABLE_EVAL_HOOKS,
    p,
    {
      model:
        env.AI_PROVIDER === "openrouter"
          ? openrouter(
              env.OPENROUTER_API_KEY || env.AI_API_KEY!,
              env.AI_MODEL,
              undefined,
              usage,
            )
          : env.AI_PROVIDER === "openai"
            ? openai(env.AI_API_KEY!, env.AI_MODEL, {}, usage)
            : undefined,
      timeout: env.AI_TIMEOUT_MS,
      attempts: env.AI_MAX_ATTEMPTS,
      maxChars: env.AI_MAX_INPUT_CHARS,
      timeoutMs: env.CONVERSATION_TURN_TIMEOUT_MS,
      delay: env.REMINDER_DELAY_MINUTES,
      observation: env.OBSERVATION_MINUTES,
      policy: { prepaid: env.ALLOW_PREPAID },
    },
    {
      signal: controller.signal,
      timeout: env.TMS_REQUEST_TIMEOUT_MS,
      max: env.TMS_MAX_ATTEMPTS,
      log: (x) => {
        requests.observe(x);
        log(x);
      },
    },
    env.TMS_RATE_LIMIT_PER_MINUTE,
  );

  const executor = new Executor(p, env.MASTER_KEY, async () => false);
  async function tick(chatOnly = false) {
    await recoverExpiredJobs(db, t);
    await remind(channels.web);
    await channels.recover(1);
    const worked = chatOnly
      ? false
      : await p.work(
          (j) => executor.executeAction(j),
          undefined,
          undefined,
          true,
        );
    // Never mark readiness on a mere HTTP probe or before the worker runs.
    await db.query(
      'update "Tenant" set heartbeat=clock_timestamp() where id=$1 and blocked is null',
      [t],
    );
    return worked;
  }
  const api = app(check, {
    tick,
    demo: env.DEMO_CHAT_ENABLED,
    worker: env.WORKER_ENABLED,
    provider: env.AI_PROVIDER,
    requests,
    p,
    channels,
    ops: env.OPS_TOKEN,
    hook: env.WEBHOOK_TOKEN,
    log,
  });
  return {
    api,
    tick,
    initializeTenant,
    env,
    db,
    controller,
    log,
    requests,
    p,
    channels,
  };
}
