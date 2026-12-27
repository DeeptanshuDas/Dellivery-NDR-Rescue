import { analytics } from "./metrics";
import { caseRow, type Filters, type Identity } from "contracts";
import type { Tx } from "database";
import { watermark } from "./events";

export const facts = `with facts as (
select r.id,v.id conversation,r.shipment,'•••• '||right(s.awb,4) awb,s.brand,e.category reason,coalesce(v.language,pref.kind,'unknown') language,
case when r.status='CLOSED' then 'CLOSED' else coalesce(v.state,r.status) end status,
coalesce(v.owner,'UNASSIGNED') owner,v.assignee actor,coalesce(v.fence,0) fence,
coalesce(case when pl.status in ('VERIFIED','PARTIAL') then pl.status end,a.status,pl.status,'NONE') verification,
greatest(r.created,last.recorded,m.created) activity,e.occurred opened,coalesce((select o.kind from "Outcome" o where o.tenant=r.tenant and o.shipment=r.shipment and o.occurred>=e.occurred and o.kind in ('DELIVERED','RETURNED') order by o.occurred desc,o.id desc limit 1),case when resolution.scheduled is not null then 'REATTEMPT_SCHEDULED' when resolution.returned then 'RTO_CONFIRMED' else s.status end) "shipmentState",rem.status reminder,
coalesce(v.owner='HUMAN' and not exists(select 1 from "PortalGrant" g where g.tenant=r.tenant and g.purpose='session' and g.actor=v.assignee and g.seen>now()-interval '2 minutes' and g.revoked is null and g.expires>now()),false) unattended,
exists(select 1 from "ActionExecution" ax where ax.tenant=r.tenant and ax.shipment=r.shipment and ax.status in ('UNKNOWN','VERIFY_PENDING','IN_FLIGHT','NEEDS_REVIEW')) blocked,
exists(select 1 from "Job" j where j.tenant=r.tenant and j.status='DEAD' and j.ref in (e.id,v.id,a.id)) dead,
m.direction='CUSTOMER' and m.created<now()-interval '15 minutes' aging,
r.status in ('READY_FOR_CONVERSATION','RESOLVED') or v.id is not null or exists(select 1 from "TimelineEvent" h where h.tenant=r.tenant and h.shipment=r.shipment and h.ref=e.id and h.kind='READY_FOR_CONVERSATION') as eligible,
(select min(coalesce(mm.accepted,mm.created)) from "Message" mm where mm.tenant=r.tenant and mm.conversation=v.id and mm.direction='AGENT' and mm.delivery in ('VISIBLE','ACCEPTED')) outreach,
resolution.finished,resolution.returned,resolution.scheduled,resolution.intervention
from "RescueCase" r join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event)
join "Shipment" s on (s.tenant,s.id)=(r.tenant,r.shipment)
left join "TimelineEvent" pref on pref.tenant=r.tenant and pref.shipment=r.shipment and pref.ref=e.id and pref.source='preference'
left join "Conversation" v on (v.tenant,v.rescue)=(r.tenant,r.id)
left join lateral (select recorded from "TimelineEvent" where tenant=r.tenant and shipment=r.shipment order by recorded desc limit 1) last on true
left join lateral (select created,direction from "Message" where tenant=r.tenant and conversation=v.id order by sequence desc limit 1) m on true
left join lateral (select status from "Reminder" where tenant=r.tenant and conversation=v.id order by due desc limit 1) rem on true
left join lateral (select id,status from "ResolutionPlan" where tenant=r.tenant and conversation=v.id order by revision desc limit 1) pl on true
left join lateral (select ax.status,ax.id from "ResolutionStep" step join "ActionExecution" ax on (ax.tenant,ax.id)=(step.tenant,step.execution) where step.tenant=r.tenant and step.plan=pl.id order by step.ordinal desc limit 1) a on true
left join lateral (select max(ax.verified) filter(where ax.kind<>'address') finished,bool_or(ax.kind='rto') returned,min(ax.verified) filter(where ax.kind='reattempt') scheduled,min(ax.verified) filter(where ax.kind<>'rto') intervention
 from "ResolutionPlan" p join "ResolutionStep" step on (p.tenant,p.id)=(step.tenant,step.plan)
 join "ActionExecution" ax on (ax.tenant,ax.id)=(step.tenant,step.execution)
 where p.tenant=r.tenant and p.conversation=v.id and p.status='VERIFIED' and ax.status='VERIFIED' and ax.kind<>'opt-out' and ax.verified is not null) resolution on true
where r.tenant=$1 and (v.channel is null or v.channel='web') and ($2::text is null or s.awb=$2 or right(s.awb,4)=$2)
), flagged as (select *,coalesce(dead or unattended or blocked or aging or owner='REVIEW' or verification='PARTIAL' or status='REVIEW',false) review from facts),
filtered as (select * from flagged where ($3::text is null or status=$3) and ($4::text is null or reason=$4) and ($5::text is null or language=$5)
and ($6::text is null or brand=$6) and ($7::text is null or owner=$7) and ($8::text is null or verification=$8)
and ($9::date is null or opened>=($9::date::timestamp at time zone 'Asia/Kolkata'))
and ($10::date is null or opened<(($10::date+1)::timestamp at time zone 'Asia/Kolkata'))
and case $11::text when 'mine' then actor=$12 when 'unassigned' then actor is null when 'review' then review else true end)`;
export const params = (t: string, f: Filters, who: Identity) => [
  t,
  f.search || null,
  f.status,
  f.reason,
  f.language,
  f.brand,
  f.owner,
  f.verification,
  f.from,
  f.to,
  f.view,
  who.actor,
];
export function present(r: Record<string, any>) {
  const next =
    r.status === "OPTED_OUT" || r.status === "CLOSED"
      ? "No further contact"
      : r.dead
        ? "Inspect failed job"
        : r.blocked
          ? "Reconcile write"
          : r.unattended
            ? "Check assignment"
            : r.status === "RESOLVED"
              ? "View outcome"
              : r.owner === "HUMAN"
                ? "Reply to customer"
                : r.review
                  ? "Review case"
                  : !r.conversation
                    ? "Check eligibility"
                    : r.status === "EXECUTING"
                      ? "Verify with carrier"
                      : r.status === "AWAITING_CONFIRMATION"
                        ? "Await confirmation"
                        : "Await reply";
  return caseRow.parse({
    ...r,
    next,
    activity: r.activity.toISOString(),
    opened: r.opened.toISOString(),
  });
}
export async function listing(c: Tx, t: string, f: Filters, who: Identity) {
  const args = params(t, f, who);
  const { metrics, items, total } = await analytics(c, facts, args, f, who);
  const options = (
    await c.query(
      facts +
        ` select array_agg(distinct brand) filter(where brand is not null) brand,array_agg(distinct reason) reason,array_agg(distinct language) language,array_agg(distinct status) status,array_agg(distinct owner) owner,array_agg(distinct verification) verification from flagged`,
      [t, null, ...args.slice(2)],
    )
  ).rows[0];
  return {
    identity: who,
    metrics,
    items: items.map(present),
    total,
    page: f.page,
    options,
    cursor: await watermark(c, t, null),
  };
}
