import type { Database } from "database";
export async function metrics(db: Database, t: string) {
  return (
    await db.query(
      `select
(select coalesce(sum(attempts),0) from "IngestionReceipt" where tenant=$1) ndr_received,
(select count(*) from "NDREvent" where tenant=$1) ndr_unique,
(select coalesce(sum(attempts-1),0) from "IngestionReceipt" where tenant=$1) ndr_duplicates,
(select count(*) from "IngestionReceipt" where tenant=$1 and status='QUARANTINED') ndr_quarantined,
(select coalesce(sum(pages),0) from "SyncRun" where tenant=$1) sync_pages,
(select count(*) from "SyncRun" where tenant=$1 and status='FAILED') sync_failures,
(select avg(extract(epoch from recorded-occurred)) from "TimelineEvent" where tenant=$1 and kind='NORMALIZED') ingestion_lag,
(select count(*) from "Job" where tenant=$1 and status in ('READY','RETRY_WAIT','RUNNING')) queue_depth,
(select greatest(0,extract(epoch from now()-min(available))) from "Job" where tenant=$1 and status in ('READY','RETRY_WAIT')) oldest_pending_job_age,
(select count(*) from "Job" where tenant=$1 and status='DEAD') dead_jobs,
(select count(*) from "Job" where tenant=$1 and status='RUNNING' and expires<now()) expired_leases,
(select coalesce(sum(attempts),0) from "ActionExecution" where tenant=$1) action_attempts,
(select count(*) from "ActionExecution" where tenant=$1 and status='VERIFIED') verified_actions,
(select count(*) from "ActionExecution" where tenant=$1 and status in ('UNKNOWN','IN_FLIGHT','VERIFY_PENDING')) unknown_actions,
(select count(*) from "ActionExecution" where tenant=$1 and status='NEEDS_REVIEW') needs_review,
(select avg(extract(epoch from v.recorded-u.recorded)) from "TimelineEvent" u join "TimelineEvent" v on v.tenant=u.tenant and v.ref=u.ref where u.tenant=$1 and u.kind='UNKNOWN' and v.kind in ('VERIFIED','NEEDS_REVIEW')) reconciliation_duration`,
      [t],
    )
  ).rows[0];
}
export class Requests {
  counts = {
    remaining_budget: 0,
    tms_requests: 0,
    retries: 0,
    throttle_429: 0,
    server_5xx: 0,
    timeouts: 0,
    permit_wait_ms: 0,
  };
  observe(x: Record<string, string | number>) {
    const c = this.counts;
    c.tms_requests++;
    if (Number(x.attempt) > 1) c.retries++;
    if (x.outcome === "throttle") c.throttle_429++;
    if (x.outcome === "server") c.server_5xx++;
    if (x.outcome === "timeout") c.timeouts++;
    c.permit_wait_ms += Number(x.permitWait ?? 0);
  }
}
