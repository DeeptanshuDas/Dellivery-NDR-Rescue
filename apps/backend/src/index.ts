import { recoverExpiredJobs } from "database";
import { remind } from "./orchestration/operations";
import { metrics } from "./metrics";
import { Executor } from "./execution";
import { createRuntime } from "./runtime";

async function startup() {
  const workerOnly = process.argv.includes("--worker-only");
  const {
    api,
    initializeTenant,
    env,
    db,
    controller,
    log,
    requests,
    p,
    channels,
  } = createRuntime();
  await initializeTenant();
  const t = env.TENANT_ID;
  const executor = new Executor(p, env.MASTER_KEY, async () => false);
  if (process.argv.includes("--once")) {
    try {
      await recoverExpiredJobs(db, t);
      await remind(channels.web);
      await channels.recover(2);
      await p.work((j) => executor.executeAction(j));
      log({ event: "worker_tick", ...(await metrics(db, t)) });
    } finally {
      await db.end();
    }
    return;
  }
  const server = workerOnly
    ? undefined
    : Bun.serve({
        idleTimeout: 150,
        hostname: "127.0.0.1",
        port: env.PORT,
        fetch: api.fetch,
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
