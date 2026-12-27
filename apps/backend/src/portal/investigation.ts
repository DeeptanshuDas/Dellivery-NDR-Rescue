import type { Tx, Vault } from "database";
import type { Identity, Action } from "contracts";
import { facts, params, present } from "./cases";

export async function investigation(
  c: Tx,
  t: string,
  rescue: string,
  who: Identity,
  vault: Vault,
) {
  const r = (
    await c.query(facts + " select * from filtered where id=$13", [
      ...params(t, { page: 1 }, who),
      rescue,
    ])
  ).rows[0];
  if (!r) return;
  const args = [t, r.conversation];
  const plans = (
    await c.query(
      `select p.*,m.sequence as confirmation from "ResolutionPlan" p left join "ConversationTurn" u on (u.tenant,u.id)=(p.tenant,p.evidence) left join "Message" m on (m.tenant,m.conversation,m.sequence)=(p.tenant,p.conversation,u.inbound) where p.tenant=$1 and p.conversation=$2 order by revision desc`,
      args,
    )
  ).rows;
  const steps = (
    await c.query(
      `select p.revision,s.ordinal,s.plan,s.execution,coalesce(a.status,s.status) status,a.reason,a.attempts,a.checks,a.verified,a.evidence is not null as evidence from "ResolutionStep" s join "ResolutionPlan" p on (p.tenant,p.id)=(s.tenant,s.plan) left join "ActionExecution" a on (a.tenant,a.id)=(s.tenant,s.execution) where p.tenant=$1 and p.conversation=$2 order by p.revision,s.ordinal`,
      args,
    )
  ).rows;
  const revisions = plans.map((p) => ({
    revision: p.revision,
    status: p.status,
    consent: p.consent,
    confirmed: p.confirmed,
    confirmation: p.confirmation,
    steps: vault.open<Action[]>(p.id, p.payload).map((x, i) => {
      const step = steps.find((s) => s.plan === p.id && s.ordinal === i);
      return {
        kind: x.kind,
        slot: x.kind === "reattempt" ? x.body.date + " · " + x.body.slot : null,
        status: step?.status ?? p.status,
        reason: step?.reason,
        attempts: step?.attempts,
        checks: step?.checks,
        verified: step?.verified,
        evidence: step?.evidence,
      };
    }),
  }));
  const notes = (
    await c.query(
      'select * from "CaseNote" where tenant=$1 and conversation=$2 order by created desc',
      args,
    )
  ).rows.map((m) => ({
    actor: m.actor,
    at: m.created,
    text:
      who.role === "viewer"
        ? "Internal note"
        : vault.open<string>(m.id, m.encrypted),
  }));
  const timeline = (
    await c.query(
      `with events as (
 select e.id,e.occurred,e.recorded,e.kind,e.source,e.ref,null::text as actor from "TimelineEvent" e
 where e.tenant=$1 and e.shipment=$3 and (
 (source in ('feed','webhook') and ref=(select event from "RescueCase" where tenant=$1 and id=$4))
 or (source='worker' and ref=(select event from "RescueCase" where tenant=$1 and id=$4))
 or split_part(ref,'_',1) in (
 select $2::text union select id from "ConversationTurn" where tenant=$1 and conversation=$2
 union select id from "ResolutionPlan" where tenant=$1 and conversation=$2
 union select id from "Reminder" where tenant=$1 and conversation=$2
 union select s.execution from "ResolutionStep" s join "ResolutionPlan" p on (p.tenant,p.id)=(s.tenant,s.plan) where p.tenant=$1 and p.conversation=$2))
 union all select id,created,created,case when sequence=1 then 'OUTREACH' else direction||'_MESSAGE' end,'message',id,coalesce(actor,direction) from "Message" where tenant=$1 and conversation=$2 and delivery='VISIBLE'
 union all select o.id,o.occurred,o.observed,o.kind,'observation',o.id,null from "Outcome" o where o.tenant=$1 and o.shipment=$3 and o.occurred>=$5
 and not exists(select 1 from "NDREvent" later where later.tenant=$1 and later.shipment=$3 and later.occurred>$5 and later.occurred<=o.occurred)
 ) select e.*,a.actor as operator from events e left join "Assignment" a on a.tenant=$1 and a.conversation=$2 and split_part(e.ref,'_',1)=$2 and split_part(e.ref,'_',2)=case when e.kind='RESUME' then (a.version+1)::text else a.version::text end
 order by occurred,recorded,e.id`,
      [...args, r.shipment, rescue, r.opened],
    )
  ).rows.map((e) => {
    const op = steps.find((s) => s.execution && e.ref.startsWith(s.execution));
    const source =
      e.source === "operator" ||
      ["CLAIM", "RESUME", "TRANSFER", "HUMAN_MESSAGE"].includes(e.kind)
        ? "Operator"
        : ["attempt", "worker"].includes(e.source)
          ? "Worker"
          : e.source === "action" || e.source === "observation"
            ? "TMS"
            : e.source === "chat" || e.source === "message"
              ? "Conversation"
              : "TMS";
    return {
      id: e.id,
      kind: e.kind,
      occurred: e.occurred,
      recorded: e.recorded,
      actor: e.actor ?? e.operator ?? e.source,
      source,
      operation: op
        ? "Revision " + op.revision + " · Step " + (op.ordinal + 1)
        : null,
    };
  });
  return { row: present(r), notes, revisions, timeline };
}
