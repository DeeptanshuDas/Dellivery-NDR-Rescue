import { metrics, Requests } from "./metrics";
import { Executor } from "./execution";
import { app } from "./app";
import { config } from "./config";
import { Database, limiter } from "database";
import { Client } from "tms-client";
import { Pipeline } from "./ingestion";
const env = config(),
  db = new Database({
    connectionString: env.DATABASE_URL,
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
  const check = async () => {
    if (
      !(
        await db.query(
          'select id from "Tenant" where id=$1 and credential=$2',
          [t, "env:TMS_API_KEY"],
        )
      ).rowCount
    )
      throw Error("CONFIG");
  };
  await check();
  const requests = new Requests();
  requests.counts.remaining_budget = env.TMS_RATE_LIMIT_PER_MINUTE;
  const client = new Client({
    secret: () => env.TMS_API_KEY,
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
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: env.PORT,
    fetch: app(check, { p, ops: env.OPS_TOKEN, hook: env.WEBHOOK_TOKEN, log })
      .fetch,
  });
  let stop = false;
  let next = 0;
  async function loop(schedule: boolean) {
    while (!stop) {
      try {
        if (schedule && Date.now() >= next) {
          await p.syncOpenNdrs();
          await p.reconcileClosedNdrs();
          log({ ...requests.counts, ...(await metrics(db, t)) });
          next = Date.now() + env.NDR_POLL_INTERVAL_MS;
        }
        if (!(await p.work((j) => executor.executeAction(j))))
          await Bun.sleep(500);
      } catch {
        if (env.LOG_LEVEL !== "silent") console.error('{"error":"worker"}');
        await Bun.sleep(2000);
      }
    }
  }
  const workers = env.WORKER_ENABLED ? [loop(true), loop(false)] : [];
  async function shutdown() {
    if (stop) return;
    stop = true;
    await server.stop();
    await Promise.all(workers);
    await db.end();
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
startup().catch(() => {
  console.error('{"error":"startup"}');
  process.exit(1);
});
