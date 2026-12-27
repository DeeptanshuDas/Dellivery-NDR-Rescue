import { mkdirSync } from "node:fs";
import { db, tenant } from "../../../tests/db";
import { Fake, events } from "../../../tests/fake";
import { Pipeline } from "../../../apps/backend/src/ingestion";
import { metrics } from "../../../apps/backend/src/metrics";
import { events as pilot } from "./dataset/loader";
import { latency } from "./metrics/aggregate";
import { save } from "./report/json";
async function stress(source: string) {
  const t = await tenant(),
    f = new Fake(),
    master = crypto.randomUUID();
  await db.query(`update "Tenant" set environment='evaluation' where id=$1`, [
    t,
  ]);
  const records = source === "pilot" ? await pilot() : events(2000);
  if (records.length !== 2000) throw Error();
  f.items = records;
  // Ensure a retry on an interrupted page, independently of random generation.
  f.faults = [200, 200, 503];
  f.seed = 20261227;
  f.failureRate = 0.025;
  const begin = performance.now(),
    durations: number[] = [];
  let peak = 0,
    counts: number[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const p = new Pipeline(db, t, f.client(), master);
    const run = await p.syncOpenNdrs();
    for (let step = 0; step < 25; step++) {
      const start = performance.now();
      await new Pipeline(db, t, f.client(), master).work();
      durations.push(Math.round(performance.now() - start));
      peak = Math.max(peak, process.memoryUsage().rss);
      const state = (
        await db.query(
          'select status from "SyncRun" where tenant=$1 and id=$2',
          [t, run],
        )
      ).rows[0];
      if (state.status === "SUCCEEDED") break;
      if (state.status === "FAILED" || step === 24) throw Error("incomplete");
      f.time += 61000;
      await db.query(
        `update "Job" set available=now() where tenant=$1 and kind='open' and status='RETRY_WAIT'`,
        [t],
      );
    }
    const { n, unique } = (
      await db.query(
        'select count(*)::int n,count(distinct event)::int as unique from "RescueCase" where tenant=$1',
        [t],
      )
    ).rows[0];
    counts.push(n);
    if (n !== 2000 || unique !== 2000) throw Error("accounting");
  }
  const seconds = (performance.now() - begin) / 1000;
  const m = await metrics(db, t);
  return {
    source,
    counts,
    seconds,
    rowsPerSecond: 4000 / seconds,
    scanAttemptMs: latency(durations),
    peakSampledRssMiB: Math.round(peak / 1048576),
    dueLagSeconds: Number(m.due_lag_seconds),
    queued: Number(m.queue_depth),
    quarantined: Number(m.ndr_quarantined),
    retries: Number(m.job_retries),
    calls: f.calls.length,
    serverErrors: f.logs.filter(
      (x) => (x as { outcome: string }).outcome === "server",
    ).length,
    expired: Number(m.expired_leases),
    dead: Number(m.dead_jobs),
  };
}
try {
  const groups = [
    "synthetic",
    ...((await Bun.file("data/pilot/ndr_events.jsonl").exists())
      ? ["pilot"]
      : []),
  ];
  const results = await Promise.all(groups.map(stress));
  mkdirSync("data/reports", { recursive: true });
  save("data/reports/load5.json", results);
  console.log(results);
  if (results.some((x) => x.expired || x.dead || x.quarantined))
    process.exitCode = 1;
} catch {
  console.error("Load failed");
  process.exitCode = 1;
} finally {
  await db.end();
}
