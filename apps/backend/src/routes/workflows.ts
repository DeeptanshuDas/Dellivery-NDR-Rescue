import type { Hono } from "hono";
import { z } from "zod";
import { enqueue, recordTimelineEvent, uuid } from "database";
import { trace } from "../diagnostics";
import { metrics, type Requests } from "../metrics";
import type { Pipeline } from "../ingestion/ingestion";

const evidence = z.uuid();
const recovery = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("recheck"),
    reason: z.enum(["DELAYED_VISIBILITY", "PROVIDER_RECOVERED"]),
  }),
  z.strictObject({
    mode: z.literal("not-applied"),
    reason: z.literal("PROVIDER_CONFIRMED_ABSENT"),
    evidence,
  }),
  z.strictObject({
    mode: z.literal("retry"),
    reason: z.enum(["DEPENDENCY_RESTORED", "CREDENTIAL_FIXED"]),
  }),
]);

// Registered only after the tenant's operator authentication middleware.
export function operatorRoutes(api: Hono, p: Pipeline, requests?: Requests) {
  const { db, tenant: t } = p;
  api.get("/api/workflows/metrics", async (c) =>
    c.json({ ...requests?.counts, ...(await metrics(db, t)) }),
  );
  api.get("/api/workflows/shipments/:id/trace", async (c) => {
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success)
      return c.json({ error: "INVALID" }, 400);
    const spans = await trace(db, t, id);
    return spans.length ? c.json({ spans }) : c.json({ error: "MISSING" }, 404);
  });
  const views = {
    pending: `select id,kind,status,attempts,available,expires,generation,error from "Job" where tenant=$1 and status in ('READY','RETRY_WAIT','RUNNING') order by available,id`,
    dead: `select id,kind,status,attempts,available,error from "Job" where tenant=$1 and status='DEAD' order by available,id`,
    unresolved: `select id,shipment,kind,status,reason,revision,attempts,dispatched,"nextCheck",deadline from "ActionExecution" where tenant=$1 and status not in ('VERIFIED','FAILED_PERMANENT') order by created,id`,
    reviews: `select id,conversation,reason,owner,status,created,updated from "Escalation" where tenant=$1 and status in ('OPEN','CLAIMED') order by created,id`,
  };
  for (const [name, query] of Object.entries(views))
    api.get("/api/workflows/" + name, async (c) => {
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(10000)
        .default(1)
        .safeParse(c.req.query("page"));
      if (!page.success) return c.json({ error: "INVALID" }, 400);
      return c.json({
        items: (
          await db.query(query + " limit 100 offset $2", [
            t,
            (page.data - 1) * 100,
          ])
        ).rows,
      });
    });
  api.get("/api/workflows/shipments/:id/timeline", async (c) =>
    c.json({
      items: (
        await db.query(
          `select kind,source,ref,recorded from "TimelineEvent" where tenant=$1 and shipment=$2 order by recorded,ctid limit 500`,
          [t, c.req.param("id")],
        )
      ).rows,
    }),
  );
  api.post("/api/workflows/jobs/:id/retry", async (c) => {
    const parsed = z
      .strictObject({
        reason: z.enum(["PROVIDER_RECOVERED", "DEPENDENCY_RESTORED"]),
        evidence,
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID" }, 400);
    const restored = await db.tx(async (tx) => {
      const id = c.req.param("id");
      const job = (
        await tx.query(
          `select j.id,j.kind,e.shipment from "Job" j left join "NDREvent" e on (j.tenant,j.ref)=(e.tenant,e.id)
 where j.tenant=$1 and j.id=$2 and j.status='DEAD' and (j.kind='hook' or (j.kind='enrich' and e.status='open')) for update of j`,
          [t, id],
        )
      ).rows[0];
      if (!job) return false;
      await tx.query(
        `update "Job" set failures=0,status='READY',available=now(),error=$3 where tenant=$1 and id=$2`,
        [t, id, parsed.data.reason],
      );
      if (job.shipment)
        await recordTimelineEvent(
          tx,
          t,
          job.shipment,
          "ops",
          parsed.data.reason,
          id + "_" + parsed.data.evidence,
        );
      else
        await tx.query(
          `insert into "IngestionReceipt"(id,tenant,source,identity,digest,status) values($1,$2,'ops',$3,$4,$5)`,
          [
            uuid(),
            t,
            id + "_" + parsed.data.evidence,
            parsed.data.evidence,
            parsed.data.reason,
          ],
        );
      return true;
    });
    return restored
      ? c.json({ status: "READY" })
      : c.json({ error: "INELIGIBLE" }, 409);
  });
  api.post("/api/workflows/credentials/check", async (c) => {
    const request = z
      .strictObject({ reason: z.literal("CREDENTIAL_FIXED"), evidence })
      .safeParse(await c.req.json().catch(() => null));
    if (!request.success) return c.json({ error: "INVALID" }, 400);
    const x = (
      await db.query(
        `select s.id,s.awb from "Shipment" s join "Tenant" t on s.tenant=t.id where s.tenant=$1 and t.blocked is not null order by s.id limit 1`,
        [t],
      )
    ).rows[0];
    if (!x) return c.json({ error: "INELIGIBLE" }, 409);
    await p.client.forJob().getShipment(x.awb);
    await db.tx(async (tx) => {
      await tx.query('update "Tenant" set blocked=null where id=$1', [t]);
      await recordTimelineEvent(
        tx,
        t,
        x.id,
        "ops",
        "CREDENTIAL_FIXED",
        request.data.evidence,
      );
    });
    return c.json({ status: "CHECKED" });
  });
  api.post("/api/workflows/actions/:id/recover", async (c) => {
    const r = recovery.safeParse(await c.req.json().catch(() => null)),
      id = c.req.param("id");
    if (!r.success || !z.uuid().safeParse(id).success)
      return c.json({ error: "INVALID" }, 400);
    const input = r.data;
    const done = await db.tx(async (tx) => {
      const a = (
        await tx.query(
          `select a.* from "Shipment" s join "ActionExecution" a on (s.tenant,s.id)=(a.tenant,a.shipment) where a.tenant=$1 and a.id=$2 and a.status='NEEDS_REVIEW' for update of s,a`,
          [t, id],
        )
      ).rows[0];
      if (!a) return false;
      if (input.mode === "not-applied") {
        await tx.query(
          `update "ActionExecution" set status='FAILED_PERMANENT',reason='MANUAL_ABSENT',evidence=$3,"nextCheck"=null where tenant=$1 and id=$2`,
          [t, id, input.evidence],
        );
      } else {
        if (
          (
            await tx.query(
              'select id from "Tenant" where id=$1 and blocked is not null',
              [t],
            )
          ).rowCount
        )
          return false;
        if (input.mode === "retry") {
          // Never replay a previously dispatched operation. Unsent work must still be current.
          if (
            a.dispatched ||
            a.attempts ||
            a.reason === "LEGACY" ||
            !a.payload ||
            !a.key
          )
            return false;
          const allowed = await tx.query(
            `select 1 from "ResolutionStep" s join "ResolutionPlan" p on (s.tenant,s.plan)=(p.tenant,p.id)
 join "Conversation" v on (v.tenant,v.id)=(p.tenant,p.conversation)
 where s.tenant=$1 and s.execution=$2 and p.status='EXECUTING' and p.revision=v.revision and p.fence=v.fence and v.owner='BOT'
 and not exists(select 1 from "ActionExecution" where tenant=$1 and shipment=$3 and id<>$2 and status not in ('VERIFIED','FAILED_PERMANENT'))
 and not exists(select 1 from "CustomerOptOut" where tenant=$1 and shipment=$3) for update of v`,
            [t, id, a.shipment],
          );
          if (!allowed.rowCount) return false;
        } else if (!a.dispatched || !a.baseline || !a.payload || !a.key)
          return false;
        const kind = input.mode === "retry" ? "action" : "reconcile";
        await enqueue(tx, t, kind, id);
        const job = await tx.query(
          `update "Job" set failures=0,status='READY',available=now(),error=null where tenant=$1 and ref=$2 and kind=$3 and status in ('READY','DEAD','SUCCEEDED')`,
          [t, id, kind],
        );
        if (!job.rowCount) return false;
        await tx.query(
          `update "ActionExecution" set status=$3,deadline=now()+interval '10 minutes',"nextCheck"=now() where tenant=$1 and id=$2`,
          [t, id, kind === "action" ? "PENDING" : "UNKNOWN"],
        );
      }
      await recordTimelineEvent(
        tx,
        t,
        a.shipment,
        "ops",
        input.reason,
        id + "_" + ("evidence" in input ? input.evidence : uuid()),
      );
      return true;
    });
    return done
      ? c.json({ status: "RECORDED" })
      : c.json({ error: "INELIGIBLE" }, 409);
  });
}
