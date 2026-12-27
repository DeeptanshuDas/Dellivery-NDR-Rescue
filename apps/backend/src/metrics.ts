import { runtime } from "./diagnostics";
import type { Database } from "database";
export async function metrics(db: Database, t: string) {
  return {
    ...runtime,
    ...(
      await db.query(
        `select
(select count(*) from "ActionExecution" where tenant=$1 and kind='opt-out' and status in ('NEEDS_REVIEW','FAILED_PERMANENT')) opt_out_failures,
(select count(*) from "CustomerOptOut" where tenant=$1) suppressed_shipments,
(select count(*) from "TimelineEvent" where tenant=$1 and kind='NORMALIZED' and recorded>now()-interval '1 minute') ingested_last_minute,
(select count(*) from "SyncRun" where tenant=$1 and status='SUCCEEDED') sync_completed,
(select count(*) from "TimelineEvent" where tenant=$1 and kind='TIMEOUT_OR_LOST_RESPONSE') lost_responses,
(select max(greatest(0,extract(epoch from now()-available))) from "Job" where tenant=$1 and status in ('READY','RETRY_WAIT') and available<=now()) due_lag_seconds,
(select coalesce(sum(greatest(attempts-1,0)),0) from "Job" where tenant=$1) job_retries,
(select stale from "Tenant" where id=$1) stale_completions,
(select blocked is not null from "Tenant" where id=$1) credential_blocked,
(select coalesce(heartbeat>now()-interval '2 minutes',false) from "Tenant" where id=$1) worker_present,
(select count(*) from "ResolutionPlan" where tenant=$1 and status='PARTIAL') partial_plans,
(select count(*) from "ActionExecution" where tenant=$1 and reason='MULTIPLE_EVENTS') suspected_duplicate_effects,
(select max(extract(epoch from now()-dispatched)) from "ActionExecution" where tenant=$1 and status in ('UNKNOWN','IN_FLIGHT','VERIFY_PENDING','NEEDS_REVIEW')) oldest_uncertain_seconds,
(select avg(extract(epoch from verified-dispatched)) from "ActionExecution" where tenant=$1 and status='VERIFIED') verification_seconds,
(select count(*) from "Reminder" where tenant=$1) reminders_scheduled,
(select count(*) from "Reminder" where tenant=$1 and status='SENT') reminders_sent,
(select count(*) from "Reminder" where tenant=$1 and status='CANCELLED') reminders_cancelled,
(select count(*) from "Reminder" where tenant=$1 and status='UNCERTAIN') reminders_uncertain,
(select count(*) from "Job" where tenant=$1 and kind='reminder' and status='CANCELLED') suppressed_outreach,
(select count(*) from "Escalation" where tenant=$1 and status in ('OPEN','CLAIMED')) review_backlog,
(select coalesce(sum(attempts),0) from "IngestionReceipt" where tenant=$1 and source<>'ops') ndr_received,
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
    ).rows[0],
  };
}
export class Requests {
  counts = {
    tms_le_100ms: 0,
    tms_le_1000ms: 0,
    tms_le_10000ms: 0,
    tms_cooldown_until_ms: 0,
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
    if (Number(x.elapsed) <= 100) c.tms_le_100ms++;
    if (Number(x.elapsed) <= 1000) c.tms_le_1000ms++;
    if (Number(x.elapsed) <= 10000) c.tms_le_10000ms++;
    if (x.outcome === "throttle")
      c.tms_cooldown_until_ms = Math.max(
        c.tms_cooldown_until_ms,
        Date.now() + Number(x.retryMs ?? 0),
      );
    if (Number(x.attempt) > 1) c.retries++;
    if (x.outcome === "throttle") c.throttle_429++;
    if (x.outcome === "server") c.server_5xx++;
    if (x.outcome === "timeout") c.timeouts++;
    c.permit_wait_ms += Number(x.permitWait ?? 0);
  }
}
