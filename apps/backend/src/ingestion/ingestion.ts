import { runtime } from "../diagnostics";
import { observe } from "./outcomes";
import {
  Database,
  uuid,
  lock,
  enqueue,
  recordTimelineEvent,
  claimJob,
  guard,
  renew,
  completeJob,
  failOrDeferJob,
  scheduleRetry,
  type Tx,
  type Job,
} from "database";
import { event, signal, type Event } from "contracts";
import { Client, TmsError } from "tms-client";
import { createHmac } from "node:crypto";
const reasons = [
  "ADDRESS_ISSUE",
  "CUSTOMER_NOT_REACHABLE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
];
export const eligible = (status: string) =>
  ["NDR", "ndr", "delivery_failed"].includes(status);
const terminal = (status: string) =>
  [
    "delivered",
    "rto_confirmed",
    "rto",
    "returned",
    "cancelled",
    "opted_out",
  ].includes(status?.toLowerCase());
export const resolveEventIdentity = (x: Event) => x.ndr_id;
export function normalizeNdrEvent(value: unknown) {
  const r = event.safeParse(value);
  if (!r.success) throw Error("INVALID_NDR");
  return r.data;
}
async function closeOutreach(c: Tx, t: string, shipment: string) {
  const rows = await c.query(
    `select v.id from "Conversation" v join "RescueCase" r on (v.tenant,v.rescue)=(r.tenant,r.id)
 where r.tenant=$1 and r.shipment=$2 and r.status='CLOSED' order by v.id for update of v`,
    [t, shipment],
  );
  for (const { id } of rows.rows) {
    await c.query(
      `update "Reminder" set status='CANCELLED',reason='CLOSURE' where tenant=$1 and conversation=$2 and status in ('PENDING','QUEUED')`,
      [t, id],
    );
    await c.query(
      `update "Job" set status='CANCELLED',error='CLOSURE' where tenant=$1 and ref=$2 and kind in ('reminder','silence') and status in ('READY','RETRY_WAIT')`,
      [t, id],
    );
  }
}
export class Pipeline {
  constructor(
    readonly db: Database,
    readonly tenant: string,
    readonly client: Client,
    private master: string,
    readonly lease = 60000,
    readonly size = 50,
    private log: (x: object) => void = () => {},
  ) {}
  private digest(value: string) {
    return createHmac("sha256", this.master).update(value).digest("hex");
  }
  async receiveWebhook(value: unknown) {
    const parsed = signal.safeParse(value);
    if (!parsed.success) throw Error("INVALID_SIGNAL");
    const { awb, ndr_id } = parsed.data.data;
    return this.db.tx(async (c) => {
      const id = uuid(),
        identity = ndr_id + "/" + awb;
      const r = await c.query(
        `insert into "IngestionReceipt"(id,tenant,source,identity,digest,status) values($1,$2,'hook',$3,$4,'PENDING') on conflict(tenant,source,identity) do update set attempts="IngestionReceipt".attempts+1 returning id`,
        [id, this.tenant, identity, this.digest(identity)],
      );
      if (r.rows[0].id !== id) return "duplicate";
      await enqueue(c, this.tenant, "hook", id);
      return "accepted";
    });
  }
  async ingestNdrEvent(c: Tx, value: unknown, status: "open" | "closed") {
    const x = normalizeNdrEvent(value),
      identity = resolveEventIdentity(x),
      t = this.tenant;
    const parcel = (
      await c.query(
        `insert into "Shipment"(id,tenant,awb) values($1,$2,$3) on conflict(tenant,awb) do update set awb=excluded.awb returning id,status`,
        [uuid(), t, x.awb],
      )
    ).rows[0];
    if (x.brand)
      await c.query(
        'update "Shipment" set brand=$3 where tenant=$1 and id=$2 and brand is distinct from $3',
        [t, parcel.id, x.brand],
      );
    const closed = status === "closed" || terminal(parcel.status);
    const id = uuid(),
      category = reasons.includes(x.reason_code) ? x.reason_code : "UNKNOWN";
    const row = (
      await c.query(
        `insert into "NDREvent"(id,tenant,shipment,source,reason,category,status,occurred) values($1,$2,$3,$4,$5,$6,$7,$8)
on conflict(tenant,source) do update set status=case when excluded.status='closed' then 'closed' else "NDREvent".status end
where "NDREvent".shipment=excluded.shipment returning id,status`,
        [
          id,
          t,
          parcel.id,
          identity,
          x.reason_code,
          category,
          closed ? "closed" : "open",
          x.attempted_at,
        ],
      )
    ).rows[0];
    if (!row) throw Error("IDENTITY_MISMATCH");
    await c.query(
      `insert into "IngestionReceipt"(id,tenant,source,identity,digest,status) values($1,$2,'feed',$3,$4,'VERIFIED') on conflict(tenant,source,identity) do update set attempts="IngestionReceipt".attempts+1`,
      [uuid(), t, identity, this.digest(identity + "/" + x.awb)],
    );
    if (row.id === id) {
      await c.query(
        `insert into "RescueCase"(id,tenant,event,shipment,status) values($1,$2,$3,$4,$5)`,
        [uuid(), t, id, parcel.id, closed ? "CLOSED" : "QUEUED"],
      );
      await recordTimelineEvent(
        c,
        t,
        parcel.id,
        "feed",
        "NORMALIZED",
        id,
        new Date(x.attempted_at),
      );
      const preferred = x.customer?.preferred_language;
      if (
        preferred &&
        ["en", "hi", "ta", "hinglish", "ta-latin"].includes(preferred)
      )
        await recordTimelineEvent(
          c,
          t,
          parcel.id,
          "preference",
          preferred,
          id,
          new Date(x.attempted_at),
        );
      if (!closed) await enqueue(c, t, "enrich", id);
    } else if (row.status === "closed") {
      await c.query(
        `update "RescueCase" set status='CLOSED' where tenant=$1 and event=$2`,
        [t, row.id],
      );
      await c.query(
        `update "Job" set status='SUCCEEDED' where tenant=$1 and kind='enrich' and ref=$2 and status in ('READY','RETRY_WAIT')`,
        [t, row.id],
      );
    }
    if (row.status === "closed") await closeOutreach(c, t, parcel.id);
    if (row.status === "closed")
      await recordTimelineEvent(c, t, parcel.id, "feed", "CLOSED", row.id);
    return row.id;
  }
  // Bound the number of cross-region round trips per presenter request.
  // Keep repeated parcels in source order and use the normal closure path.
  private async openPage(c: Tx, rows: Event[]) {
    if (!rows.length) return;
    const page = rows.map(normalizeNdrEvent);
    if (
      new Set(page.map((x) => x.awb)).size !== page.length ||
      new Set(page.map(resolveEventIdentity)).size !== page.length
    ) {
      for (const x of page) await this.ingestNdrEvent(c, x, "open");
      return;
    }
    const parcels = await c.query(
      `insert into "Shipment"(id,tenant,awb,brand)
       select gen_random_uuid()::text,$1,awb,brand from jsonb_to_recordset($2) p(awb text,brand text) order by awb
       on conflict(tenant,awb) do update set brand=coalesce(excluded.brand,"Shipment".brand)
       returning id,awb,status`,
      [
        this.tenant,
        JSON.stringify(
          page.map((x) => ({ awb: x.awb, brand: x.brand || null })),
        ),
      ],
    );
    const byAwb = new Map(parcels.rows.map((r) => [r.awb, r]));
    const open = [];
    for (const x of page) {
      const parcel = byAwb.get(x.awb);
      if (!parcel) throw Error("MISSING_SHIPMENT");
      if (terminal(parcel.status)) await this.ingestNdrEvent(c, x, "open");
      else
        open.push({
          source: resolveEventIdentity(x),
          shipment: parcel.id,
          event: uuid(),
          reason: x.reason_code,
          category: reasons.includes(x.reason_code) ? x.reason_code : "UNKNOWN",
          occurred: x.attempted_at,
          preferred: x.customer?.preferred_language,
          digest: this.digest(resolveEventIdentity(x) + "/" + x.awb),
        });
    }
    if (!open.length) return;
    // Only rows whose new ID was inserted can create cases, jobs or history.
    // The whole statement and the sync cursor share the fenced transaction.
    const result = await c.query(
      `with incoming as (
        select * from jsonb_to_recordset($2) i(event text,shipment text,source text,
          reason text,category text,occurred timestamptz,preferred text,digest text)
      ), matched as (
        insert into "NDREvent"(id,tenant,shipment,source,reason,category,status,occurred)
        select event,$1,shipment,source,reason,category,'open',occurred from incoming order by source
        on conflict(tenant,source) do update set status="NDREvent".status
          where "NDREvent".shipment=excluded.shipment
        returning id,source,status
      ), fresh as (
        select i.* from incoming i join matched m on m.id=i.event
      ), receipts as (
        insert into "IngestionReceipt"(id,tenant,source,identity,digest,status)
        select gen_random_uuid()::text,$1,'feed',i.source,i.digest,'VERIFIED'
        from incoming i join matched m using(source) where m.status='open'
        on conflict(tenant,source,identity) do update set attempts="IngestionReceipt".attempts+1
      ), cases as (
        insert into "RescueCase"(id,tenant,event,shipment,status)
        select gen_random_uuid()::text,$1,event,shipment,'QUEUED' from fresh
      ), history as (
        insert into "TimelineEvent"(id,tenant,shipment,source,kind,ref,dedupe,occurred,recorded)
        select gen_random_uuid()::text,$1,shipment,h.origin,h.kind,event,h.kind||event,occurred,clock_timestamp()
        from fresh cross join lateral (values ('feed','NORMALIZED'),('preference',preferred)) h(origin,kind)
        where h.origin='feed' or h.kind in ('en','hi','ta','hinglish','ta-latin')
      ), jobs as (
        insert into "Job"(id,tenant,kind,ref,dedupe,priority)
        select gen_random_uuid()::text,$1,'enrich',event,'enrich'||event,0 from fresh
      ) select source,status from matched`,
      [this.tenant, JSON.stringify(open)],
    );
    if (result.rowCount !== open.length) throw Error("IDENTITY_MISMATCH");
    const closed = new Set(
      result.rows.filter((r) => r.status === "closed").map((r) => r.source),
    );
    for (const x of page)
      if (closed.has(resolveEventIdentity(x)))
        await this.ingestNdrEvent(c, x, "open");
  }
  async schedule(filter: "open" | "closed") {
    const t = this.tenant;
    return this.db.tx(async (c) => {
      await lock(c, t + filter);
      const existing = (
        await c.query(
          `select id from "SyncRun" where tenant=$1 and filter=$2 and finished is null`,
          [t, filter],
        )
      ).rows[0];
      if (existing) return existing.id as string;
      const id = uuid();
      await c.query(
        `insert into "SyncRun"(id,tenant,filter,status) values($1,$2,$3,'QUEUED')`,
        [id, t, filter],
      );
      await enqueue(c, t, filter, id);
      return id;
    });
  }
  syncOpenNdrs() {
    return this.schedule("open");
  }
  reconcileClosedNdrs() {
    return this.schedule("closed");
  }
  private async scan(j: Job, status: "open" | "closed", singlePage: boolean) {
    const previous = (
      await this.db.query(
        'select pages,total,error,status from "SyncRun" where tenant=$1 and id=$2',
        [j.tenant, j.ref],
      )
    ).rows[0];
    let pages =
        previous.error === "throttle" ||
        previous.status === "QUEUED" ||
        (singlePage && previous.status === "RETRY_WAIT")
          ? previous.pages
          : 0,
      total = pages ? previous.total : 0;
    for await (const { items: rows, next_page } of this.client
      .forJob(j.signal)
      .pageBatches(
        {
          status,
          per_page: this.size,
        },
        pages + 1,
      )) {
      if (
        singlePage &&
        next_page !== null &&
        (next_page !== pages + 2 || next_page > 1000)
      )
        throw new TmsError("incomplete", "ndr");
      await this.db.tx(async (c) => {
        await guard(c, j);
        if (singlePage && status === "open") await this.openPage(c, rows);
        else for (const x of rows) await this.ingestNdrEvent(c, x, status);
        await c.query(
          `update "SyncRun" set pages=$3,total=$4,status=$5,error=null where tenant=$1 and id=$2`,
          [
            j.tenant,
            j.ref,
            ++pages,
            (total += rows.length),
            singlePage && next_page !== null ? "QUEUED" : "RUNNING",
          ],
        );
        await guard(c, j);
        if (singlePage && next_page !== null) {
          // Release the fenced job atomically with the committed page. This
          // continuation consumes no failure budget and survives a cold start.
          await c.query(
            `update "Job" set status='READY',owner=null,expires=null,available=clock_timestamp(),error=null where tenant=$1 and id=$2`,
            [j.tenant, j.id],
          );
        } else if (singlePage) {
          await c.query(
            `update "SyncRun" set status='SUCCEEDED',finished=now() where tenant=$1 and id=$2`,
            [j.tenant, j.ref],
          );
          await completeJob(c, j);
        }
      });
      if (singlePage) return;
    }
    await this.db.tx(async (c) => {
      await guard(c, j);
      await c.query(
        `update "SyncRun" set status='SUCCEEDED',finished=now(),error=null where tenant=$1 and id=$2`,
        [j.tenant, j.ref],
      );
      await completeJob(c, j);
    });
  }
  async matches(
    awb: string,
    id: string,
    status: "open" | "closed",
    signal?: AbortSignal,
  ) {
    for await (const x of this.client.forJob(signal).iterateNdrEvents({
      awb,
      status,
      per_page: this.size,
    }))
      if (x.ndr_id === id && x.awb === awb) return x;
  }
  private async verifySignal(j: Job) {
    const args = [j.tenant, j.ref];
    const [id, awb] = (
      await this.db.query(
        'select identity from "IngestionReceipt" where tenant=$1 and id=$2',
        args,
      )
    ).rows[0].identity.split("/");
    const open = await this.matches(awb, id, "open", j.signal),
      x = open ?? (await this.matches(awb, id, "closed", j.signal));
    if (!x) throw Error("UNVERIFIED");
    await this.db.tx(async (c) => {
      await guard(c, j);
      await this.ingestNdrEvent(c, x, open ? "open" : "closed");
      await c.query(
        `update "IngestionReceipt" set status='VERIFIED' where tenant=$1 and id=$2`,
        args,
      );
      await completeJob(c, j);
    });
  }
  async enrichShipment(j: Job) {
    const args = [j.tenant, j.ref];
    const row = (
      await this.db.query(
        `select s.awb,e.source,e.shipment,e.status,s.status as cached,s.verified>now()-interval '15 seconds' as fresh from "NDREvent" e join "Shipment" s on e.tenant=s.tenant and e.shipment=s.id where e.tenant=$1 and e.id=$2`,
        args,
      )
    ).rows[0];
    if (row.status === "closed") return this.db.tx((c) => completeJob(c, j));
    const started = (await this.db.query("select clock_timestamp() as started"))
      .rows[0].started;
    const snapshot =
      row.fresh && row.cached
        ? { status: row.cached }
        : await this.client.forJob(j.signal).getShipment(row.awb);
    const open = await this.matches(row.awb, row.source, "open", j.signal);
    const closed =
      !open && (await this.matches(row.awb, row.source, "closed", j.signal));
    if (!open && !closed) throw Error("UNVERIFIED");
    await this.db.tx(async (c) => {
      await guard(c, j);
      if (closed) await this.ingestNdrEvent(c, closed, "closed");
      if ("timeline" in snapshot)
        await observe(c, j.tenant, row.shipment, snapshot);
      const current = (
        await c.query(
          'select status,verified from "Shipment" where tenant=$1 and id=$2 for update',
          [j.tenant, row.shipment],
        )
      ).rows[0];
      if (
        !row.fresh &&
        !terminal(current.status) &&
        (!current.verified || current.verified <= started)
      ) {
        await c.query(
          'update "Shipment" set status=$3,verified=now() where tenant=$1 and id=$2',
          [j.tenant, row.shipment, snapshot.status],
        );
        current.status = snapshot.status;
      }
      const state =
        terminal(current.status) || closed
          ? "CLOSED"
          : eligible(current.status)
            ? "READY_FOR_CONVERSATION"
            : "REVIEW";
      if (terminal(current.status))
        await c.query(
          `update "Job" set status='SUCCEEDED' where tenant=$1 and kind='enrich' and status in ('READY','RETRY_WAIT') and ref in (select id from "NDREvent" where tenant=$1 and shipment=$2)`,
          [j.tenant, row.shipment],
        );
      if (terminal(current.status))
        await c.query(
          `update "RescueCase" set status='CLOSED' where tenant=$1 and shipment=$2`,
          [j.tenant, row.shipment],
        );
      const r = await c.query(
        `update "RescueCase" set status=$3 where tenant=$1 and event=$2 and status='QUEUED'`,
        [...args, state],
      );
      await recordTimelineEvent(
        c,
        j.tenant,
        row.shipment,
        "worker",
        "ENRICHED",
        j.ref,
      );
      if (terminal(current.status))
        await closeOutreach(c, j.tenant, row.shipment);
      if (r.rowCount || terminal(current.status))
        await recordTimelineEvent(
          c,
          j.tenant,
          row.shipment,
          "worker",
          state,
          j.ref,
        );
      await completeJob(c, j);
    });
  }
  async work(
    execute?: (j: Job) => Promise<void>,
    action?: string,
    kinds?: ("open" | "closed")[],
    singlePage = false,
  ) {
    const j = await claimJob(this.db, this.tenant, this.lease, action, kinds);
    if (!j) return false;
    const start = Date.now();
    const report = (outcome: string) =>
      this.log({
        jobId: j.id,
        actionId: j.kind === "action" ? j.ref : undefined,
        tenant: this.digest(this.tenant).slice(0, 16),
        kind: j.kind,
        attempt: j.attempts,
        elapsed: Date.now() - start,
        outcome,
      });
    const controller = new AbortController();
    j.signal = controller.signal;
    const lease =
      singlePage && (j.kind === "open" || j.kind === "closed")
        ? Math.max(180000, this.lease)
        : this.lease;
    const timer = setInterval(
      () =>
        void renew(this.db, j, lease)
          .then((ok) => {
            if (!ok) {
              runtime.lease_losses++;
              controller.abort();
            } else runtime.lease_renewals++;
          })
          .catch(() => controller.abort()),
      lease / 3,
    );
    try {
      if (j.kind === "open" || j.kind === "closed") {
        if (singlePage && !(await renew(this.db, j, lease)))
          throw Error("LEASE_LOST");
        await this.scan(j, j.kind, singlePage);
      } else if (j.kind === "hook") await this.verifySignal(j);
      else if (j.kind === "enrich") await this.enrichShipment(j);
      else if (["action", "reconcile"].includes(j.kind) && execute)
        await execute(j);
      else throw Error("UNKNOWN_JOB");
      report("succeeded");
    } catch (e) {
      const reason = e instanceof TmsError ? e.category : "processing";
      report(reason);
      if (e instanceof Error && e.message === "LEASE_LOST") {
        await this.db.query('update "Tenant" set stale=stale+1 where id=$1', [
          j.tenant,
        ]);
        return true;
      }
      await this.db.tx(async (c) => {
        const throttle = e instanceof TmsError && e.category === "throttle";
        const dead = !throttle && j.failures + 1 >= j.maximum;
        if (e instanceof TmsError && e.category === "auth")
          await c.query('update "Tenant" set blocked=now() where id=$1', [
            j.tenant,
          ]);
        await guard(c, j);
        if (["action", "reconcile", "enrich"].includes(j.kind)) {
          const table =
            j.kind !== "enrich" ? '"ActionExecution"' : '"NDREvent"';
          const record = await c.query(
            "select shipment from " + table + " where tenant=$1 and id=$2",
            [j.tenant, j.ref],
          );
          if (record.rowCount)
            await recordTimelineEvent(
              c,
              j.tenant,
              record.rows[0].shipment,
              "worker",
              dead ? "DEAD" : "RETRY_" + j.attempts,
              j.ref,
            );
        }
        if (j.kind === "open" || j.kind === "closed")
          await c.query(
            `update "SyncRun" set status=$3,error=$4,finished=case when $3='FAILED' then now() end where tenant=$1 and id=$2`,
            [j.tenant, j.ref, dead ? "FAILED" : "RETRY_WAIT", reason],
          );
        if (["action", "reconcile"].includes(j.kind) && dead) {
          const result = await c.query(
            `update "ActionExecution" set status='NEEDS_REVIEW',reason=$3 where tenant=$1 and id=$2 and status not in ('VERIFIED','FAILED_PERMANENT','NEEDS_REVIEW') returning shipment`,
            [j.tenant, j.ref, reason],
          );
          if (result.rowCount)
            await recordTimelineEvent(
              c,
              j.tenant,
              result.rows[0].shipment,
              "action",
              "NEEDS_REVIEW",
              j.ref,
            );
        }
        if (j.kind === "hook" && dead)
          await c.query(
            `update "IngestionReceipt" set status='QUARANTINED' where tenant=$1 and id=$2`,
            [j.tenant, j.ref],
          );
        if (throttle)
          await scheduleRetry(c, j, reason, e.retryMs || 1000, false);
        else await failOrDeferJob(c, j, reason);
      });
    } finally {
      clearInterval(timer);
    }
    return true;
  }
}
