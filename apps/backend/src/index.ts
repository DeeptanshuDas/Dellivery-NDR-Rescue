import { readiness, usage } from "./diagnostics";
import { recoverExpiredJobs } from "database";
import { remind } from "./orchestration/operations";
import { Channels } from "./channels";
import { openai, openrouter } from "rescue-agent";
import { metrics, Requests } from "./metrics";
import { Executor } from "./execution";
import { app } from "./app";
import { config } from "./config";
import { Database, limiter } from "database";
import { Client } from "tms-client";
import { Pipeline } from "./ingestion/ingestion";
const controller = new AbortController(),
  workerOnly = process.argv.includes("--worker-only");
const env = config(),
  db = new Database({
    connectionString: env.DATABASE_URL,
    max: 12,
    connectionTimeoutMillis: 5000,
  });
const log = (x: object) => {
  if (env.LOG_LEVEL === "info") console.log(JSON.stringify(x));
};
async function startup() {
  const t = env.TENANT_ID;
  await db.query(
    'insert into "Tenant"(id,credential) values($1,$2) on conflict do nothing',
    [t, "env:TMS_API_KEY"],
  );
  const check = () => readiness(db, t, env.WORKER_ENABLED);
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
  const executor = new Executor(p, env.MASTER_KEY, async () => false);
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
  const server = workerOnly
    ? undefined
    : Bun.serve({
        idleTimeout: 150,
        hostname: "127.0.0.1",
        port: env.PORT,
        fetch: app(check, {
          requests,
          p,
          channels,
          ops: env.OPS_TOKEN,
          hook: env.WEBHOOK_TOKEN,
          log,
        }).fetch,
      });
  let stop = false,
    next = 0,
    recovery = 0;
  const jitter = (ms: number) => Math.ceil(ms * (0.9 + Math.random() * 0.2));
  async function loop(slot: number) {
    while (!stop) {
      try {
        if (slot === 0 && Date.now() >= recovery) {
          await recoverExpiredJobs(db, t);
          await db.query(
            'update "Tenant" set heartbeat=clock_timestamp() where id=$1',
            [t],
          );
          recovery = Date.now() + jitter(env.WORKER_RECOVERY_MS);
        }
        if (slot === 0 && Date.now() >= next) {
          if (
            (
              await db.query(
                'select id from "Tenant" where id=$1 and blocked is null',
                [t],
              )
            ).rowCount
          ) {
            await p.syncOpenNdrs();
            await p.reconcileClosedNdrs();
          }
          log({ ...requests.counts, ...(await metrics(db, t)) });
          next = Date.now() + env.NDR_POLL_INTERVAL_MS;
        }
        if (slot === 0) {
          await remind(channels.web);
          if (!stop) await channels.recover(1);
        }
        if (!stop && (await p.work((j) => executor.executeAction(j)))) continue;
      } catch {
        log({ error: "worker" });
      }
      await Bun.sleep(jitter(env.WORKER_POLL_MS));
    }
  }
  const workers =
    workerOnly || (env.WORKER_ENABLED && !process.argv.includes("--api-only"))
      ? Array.from({ length: env.WORKER_CONCURRENCY }, (_, i) => loop(i))
      : [];
  async function shutdown() {
    if (stop) return;
    stop = true;
    const deadline = setTimeout(() => {
      controller.abort();
      process.exit(0);
    }, env.WORKER_DRAIN_MS);
    await server?.stop();
    await Promise.allSettled(workers);
    await db.end();
    clearTimeout(deadline);
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
startup().catch(() => {
  console.error('{"error":"startup"}');
  process.exit(1);
});
