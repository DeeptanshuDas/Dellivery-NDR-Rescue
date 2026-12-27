import { scorecard, type Filters, type Identity } from "contracts";
import type { Tx } from "database";

// Use one snapshot for the cards, denominators and the page of contributing cases.
const cohort = `, base as materialized (
 select *, outreach<=now() contacted, finished<=now() resolved,
 extract(epoch from finished-outreach)/60.0 minutes
 from filtered where eligible and opened<=now()
), parcels as (
 select shipment,min(opened) first_ndr,min(intervention) intervention,min(scheduled) scheduled
 from base group by shipment
), outcomes as (
 select p.shipment,p.first_ndr<=now()-make_interval(days=>$13::int) mature,
 bool_or(o.kind='DELIVERED' and o.occurred>p.intervention) saved,
 bool_or(o.kind='RETURNED') final_return,
 bool_or(o.kind='DELIVERED') delivered,
 bool_or(o.kind='DELIVERED' and o.occurred>p.scheduled) success,
 bool_or(o.kind in ('DELIVERED','REATTEMPT_FAILED','RETURNED') and o.occurred>p.scheduled) completed
 from parcels p left join "Outcome" o on o.tenant=$1 and o.shipment=p.shipment
 and o.occurred>=p.first_ndr and o.occurred<=now() and o.observed<=now()
 group by p.shipment,p.first_ndr
), stats as (
 select now() cutoff,
 (select count(*) from filtered)-(select count(*) from base) excluded,
 (select count(*) from filtered f where exists(select 1 from "ResolutionPlan" p join "ResolutionStep" step on (step.tenant,step.plan)=(p.tenant,p.id) join "ActionExecution" a on (a.tenant,a.id)=(step.tenant,step.execution) where p.tenant=$1 and p.conversation=f.conversation and a.kind='address' and a.status='VERIFIED' and a.verified is not null)) addresses,
 (select count(*) from filtered f where f.status='OPTED_OUT') opt_outs,
 (select count(*) from filtered f where exists(select 1 from "Escalation" e where e.tenant=$1 and e.conversation=f.conversation)) escalated,
 count(*) eligible,count(*) filter(where contacted) contacted,count(*) filter(where resolved) resolved,
 count(*) filter(where resolved and returned) confirmed_returns,
 count(*) filter(where contacted and resolved and minutes>=0) timed,
 percentile_cont(.5) within group(order by minutes) filter(where contacted and resolved and minutes>=0) median,
 percentile_cont(.9) within group(order by minutes) filter(where contacted and resolved and minutes>=0) p90
 from base
), totals as (
 select count(*) filter(where mature) matured,count(*) filter(where not mature) observing,
 count(*) filter(where mature and delivered is not true and final_return is not true) unknown_count,
 count(*) filter(where mature and saved) rescued,count(*) filter(where mature and final_return) returned,
 count(*) filter(where success) reattempt,count(*) filter(where completed) completed,
 (select count(*) from parcels where scheduled<=now()) scheduled
 from outcomes
), matched as (
 select f.* from filtered f left join base b on b.id=f.id left join outcomes o on o.shipment=b.shipment
 where case $14::text
 when 'contacted' then b.contacted when 'resolved' then b.resolved
 when 'timed' then b.contacted and b.resolved and b.minutes>=0
 when 'rescued' then o.mature and o.saved when 'returned' then o.mature and o.final_return
 when 'reattempt' then o.success else true end
), page as (
 select * from matched order by opened desc,id desc limit 12 offset $15
)
select stats.*, totals.*, (select count(*) from matched) total,
 (select json_agg(page order by opened desc,id desc) from page) items from stats cross join totals`;

export async function analytics(
  c: Tx,
  facts: string,
  args: unknown[],
  filters: Filters,
  who: Identity,
) {
  const days = Number(process.env.RESCUE_MATURITY_DAYS ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw Error("MATURITY");
  const r = (
    await c.query(facts + cohort, [
      ...args,
      days,
      filters.metric,
      (filters.page - 1) * 12,
    ])
  ).rows[0];
  const available = +r.matured > +r.unknown_count;
  const percent = (n: number, d: number) =>
    +d ? Math.round((10000 * n) / d) / 100 : null;
  const metrics = scorecard.parse({
    asOf: r.cutoff.toISOString(),
    environment: who.environment,
    days,
    eligible: +r.eligible,
    excluded: +r.excluded,
    contacted: +r.contacted,
    coverage: percent(r.contacted, r.eligible),
    resolved: +r.resolved,
    confirmedReturns: +r.confirmed_returns,
    addresses: +r.addresses,
    optOuts: +r.opt_outs,
    escalated: +r.escalated,
    scheduled: +r.scheduled,
    timed: +r.timed,
    median: r.median,
    p90: r.p90,
    matured: +r.matured,
    observing: +r.observing,
    unknown: +r.unknown_count,
    rescued: +r.rescued,
    returned: +r.returned,
    deliveryAvailable: available,
    rescueRate: available ? percent(r.rescued, r.matured) : null,
    returnRate: available ? percent(r.returned, r.matured) : null,
    reattempt: +r.reattempt,
    completed: +r.completed,
    successRate: percent(r.reattempt, r.completed),
  });
  const items: Record<string, unknown>[] = (r.items ?? []).map(
    (item: Record<string, string>) => ({
      ...item,
      activity: new Date(item.activity),
      opened: new Date(item.opened),
    }),
  );
  return { metrics, items, total: +r.total };
}
