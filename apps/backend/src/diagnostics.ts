import { createHash } from "node:crypto";
import type { Database } from "database";

// Reconstruct spans from committed records. No untrusted value is copied into a label.
const stages = new Set([
  "NORMALIZED",
  "CONTACTED",
  "RECEIVED",
  "PLAN",
  "CONFIRMED",
  "PENDING",
  "IN_FLIGHT",
  "DISPATCH",
  "PROVIDER_ERROR",
  "TIMEOUT_OR_LOST_RESPONSE",
  "UNKNOWN",
  "VERIFY_PENDING",
  "VERIFIED",
  "RESOLVED",
  "NEEDS_REVIEW",
  "FAILED_PERMANENT",
  "OPTED_OUT",
  "REMINDER",
  "CLOSED",
  "HUMAN_REVIEW",
  "EXTRACT_LOCAL",
  "EXTRACT_MODEL",
  "JOB_CLAIM",
  "RECONCILE",
  "OUTBOUND",
  "OPS_UPDATE",
]);
const opaque = (id: string) => createHash("sha256").update(id).digest("hex");
export async function trace(db: Database, t: string, id: string) {
  const result = await db.query(
    `with events as (
 select id,kind,recorded from "TimelineEvent" where tenant=$1 and shipment=$2
 union all select m.id,'OUTBOUND',m.created from "Message" m join "Conversation" v on (m.tenant,m.conversation)=(v.tenant,v.id)
 join "RescueCase" r on (r.tenant,r.id)=(v.tenant,v.rescue) where r.tenant=$1 and r.shipment=$2 and m.direction<>'CUSTOMER'
 union all select p.id,'OPS_UPDATE',p.created from "PortalChange" p join "RescueCase" r on r.tenant=p.tenant and (r.id=p.aggregate or r.shipment=p.aggregate) where r.tenant=$1 and r.shipment=$2)
 select id,kind,recorded from events order by recorded,id limit 500`,
    [t, id],
  );
  const traceId = opaque(t + "/" + id).slice(0, 32);
  return result.rows
    .filter((x) => stages.has(x.kind))
    .map((x) => ({
      traceId,
      spanId: opaque(x.id).slice(0, 16),
      name: x.kind,
      at: x.recorded,
    }));
}
export async function readiness(
  db: Database,
  t: string,
  requireWorker: boolean,
) {
  const row = (
    await db.query(
      `select credential='env:TMS_API_KEY' configured,heartbeat>clock_timestamp()-interval '120 seconds' fresh,blocked is not null blocked from "Tenant" where id=$1`,
      [t],
    )
  ).rows[0];
  if (!row?.configured || row.blocked || (requireWorker && !row.fresh))
    throw Error("UNAVAILABLE");
}
export const runtime = {
  lease_renewals: 0,
  lease_losses: 0,
  agent_calls: 0,
  agent_ms: 0,
  extraction_failures: 0,
  model_calls: 0,
  model_errors: 0,
  model_input_tokens: 0,
  model_output_tokens: 0,
  model_usage_unknown: 0,
  sse_active: 0,
  sse_reconnects: 0,
  sse_resets: 0,
  sse_replayed: 0,
  sse_lag_ms: 0,
  portal_4xx: 0,
  portal_5xx: 0,
  auth_failures: 0,
};
export function usage(input?: number, output?: number) {
  if (input == null || output == null) runtime.model_usage_unknown++;
  runtime.model_input_tokens += input ?? 0;
  runtime.model_output_tokens += output ?? 0;
}
