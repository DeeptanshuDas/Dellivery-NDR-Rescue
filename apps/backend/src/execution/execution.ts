import { availableSlots } from "contracts";
import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { validate, action, token, type Snapshot, type Action } from "contracts";
import {
  backoff,
  scheduleRetry,
  session,
  Vault,
  uuid,
  lock,
  enqueue,
  recordTimelineEvent,
  guard,
  completeJob,
  type Job,
  type Tx,
} from "database";
import { Resolutions } from "../orchestration/resolution";
import { TmsError } from "tms-client";
import { Pipeline, eligible } from "../ingestion/ingestion";
const operation = z.strictObject({
  tenant: z.uuid(),
  shipment: z.uuid(),
  operation: token,
  revision: z.int().positive(),
  authorization: token,
  input: action,
});
export type Operation = z.infer<typeof operation>;
type Row = {
  id: string;
  tenant: string;
  shipment: string;
  kind: string;
  operation: string;
  authorization: string;
  revision: number;
  key: string;
  digest: string;
  payload: string;
  status: string;
  baseline: string | null;
  created: Date;
  checks: number;
  attempts: number;
  deadline: Date;
  dispatched: Date | null;
  reason: string | null;
  awb: string;
};
const uncertain = ["IN_FLIGHT", "UNKNOWN", "VERIFY_PENDING"];
type Proof = Pick<Row, "baseline" | "key" | "kind">;
export function classifyEvidence(
  row: Proof,
  s: Snapshot | undefined,
  input: Action,
  rejection = false,
) {
  if (rejection)
    return { status: "DEFINITIVE_REJECTION", reason: "VALIDATION" } as const;
  if (!row.baseline || !s || input.kind !== row.kind)
    return { status: "INCONCLUSIVE", reason: "NO_BASELINE" } as const;
  let cursor: unknown;
  try {
    cursor = JSON.parse(row.baseline);
  } catch {
    return { status: "INCONCLUSIVE", reason: "BAD_CURSOR" } as const;
  }
  const seen = z.array(token).safeParse(cursor);
  if (!seen.success)
    return { status: "INCONCLUSIVE", reason: "BAD_CURSOR" } as const;
  const fresh = s.timeline.filter((e) => !seen.data.includes(e.id));
  const keyed = fresh.filter((e) => e.idempotency_key === row.key);
  const changes = fresh.filter(
    (e) => "event" in e && e.event === eventName[input.kind],
  );
  if (keyed.length + changes.length > 1)
    return { status: "CONFLICT", reason: "MULTIPLE_EVENTS" } as const;
  const event = keyed[0] ?? changes[0];
  if (!event)
    return { status: "PENDING_VISIBILITY", reason: "NO_NEW_EVENT" } as const;
  if (keyed.length && (event.action !== input.kind || event.applied !== true))
    return { status: "CONFLICT", reason: "KEY_MISMATCH" } as const;
  if (!effect(s, input))
    return { status: "PENDING_VISIBILITY", reason: "STATE_MISMATCH" } as const;
  if (
    "detail" in event &&
    ((input.kind === "reattempt" &&
      event.detail !==
        input.body.date + " " + input.body.slot + ": " + input.body.note) ||
      (input.kind === "rto" && event.detail !== input.body.reason))
  )
    return { status: "CONFLICT", reason: "DETAIL_MISMATCH" } as const;
  return {
    status: "VERIFIED",
    reason: keyed.length ? "KEYED_EFFECT" : "NEW_EVENT_AND_STATE",
    id: event.id,
  } as const;
}
export function verifyAction(row: Proof, snapshot: Snapshot, input?: Action) {
  if (!input) {
    if (!row.baseline) return;
    const previous = z.array(token).parse(JSON.parse(row.baseline));
    const exact = snapshot.timeline.filter(
      (e) =>
        e.idempotency_key === row.key &&
        e.action === row.kind &&
        e.applied &&
        !previous.includes(e.id),
    );
    return exact.length === 1 ? exact[0].id : undefined;
  }
  const result = classifyEvidence(row, snapshot, input);
  return result.status === "VERIFIED" ? result.id : undefined;
}
const eventName = {
  reattempt: "REATTEMPT_SCHEDULED",
  address: "ADDRESS_UPDATED",
  "payment-mode": "PAYMENT_LINK_SENT",
  rto: "RTO_CONFIRMED",
  "opt-out": "CUSTOMER_OPTED_OUT",
};
function effect(s: Snapshot, a: Action) {
  switch (a.kind) {
    case "reattempt":
      return (
        s.status === "REATTEMPT_SCHEDULED" &&
        s.next_attempt?.date === a.body.date &&
        s.next_attempt.slot === a.body.slot
      );
    case "address":
      return (
        !!s.address &&
        Object.entries(a.body).every(
          ([k, v]) => s.address?.[k as keyof typeof a.body] === v,
        )
      );
    case "rto":
      return s.status === "RTO_CONFIRMED";
    case "payment-mode":
      return s.payment_mode === "PREPAID_PENDING";
    case "opt-out":
      return s.opted_out === true;
  }
}
export class Executor {
  constructor(
    private p: Pipeline,
    private master: string,
    private authorized: (op: Operation) => Promise<boolean>,
    private afterSend?: () => void,
  ) {}
  private hash(value: string) {
    return createHmac("sha256", this.master).update(value).digest("hex");
  }
  private seal(value: string, id: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv(
        "aes-256-gcm",
        Buffer.from(this.hash("executor"), "hex"),
        iv,
      );
    cipher.setAAD(Buffer.from(id));
    return Buffer.concat([
      iv,
      cipher.update(value),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64");
  }
  private read(r: Row, current = true): Action {
    const b = Buffer.from(r.payload, "base64");
    const d = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(this.hash("executor"), "hex"),
      b.subarray(0, 12),
    );
    d.setAAD(Buffer.from(r.id));
    d.setAuthTag(b.subarray(-16));
    const plain = Buffer.concat([
      d.update(b.subarray(12, -16)),
      d.final(),
    ]).toString();
    if (this.hash(plain) !== r.digest) throw Error("CONFLICT");
    return current
      ? validate(JSON.parse(plain), this.p.client.now())
      : action.parse(JSON.parse(plain));
  }
  async createAuthorizedAction(value: Operation, tx?: Tx) {
    const parsed = operation.safeParse(value);
    if (!parsed.success || parsed.data.tenant !== this.p.tenant)
      throw Error("UNAUTHORIZED");
    const op = parsed.data;
    if (!(await this.authorized(structuredClone(op))))
      throw Error("UNAUTHORIZED");
    const {
      tenant: t,
      shipment,
      operation: name,
      revision,
      authorization,
      input,
    } = op;
    const key = this.hash(JSON.stringify([t, name, revision])),
      body = JSON.stringify(input),
      digest = this.hash(body);
    const create = async (c: Tx) => {
      await lock(c, t + "actions");
      const old = (
        await c.query(
          'select id,shipment,digest,"authorization" from "ActionExecution" where tenant=$1 and operation=$2 and revision=$3',
          [t, name, revision],
        )
      ).rows[0];
      if (old) {
        if (
          old.shipment !== shipment ||
          old.digest !== digest ||
          old.authorization !== authorization
        )
          throw Error("CONFLICT");
        return String(old.id);
      }
      validate(input, this.p.client.now());
      const reused = await c.query(
        `select id from "ActionExecution" where tenant=$1 and (("authorization"=$2) or (operation=$3 and (revision>=$4 or shipment<>$5)))`,
        [t, authorization, name, revision, shipment],
      );
      if (reused.rowCount) throw Error("CONFLICT");
      const pending = await c.query(
        `select id from "ActionExecution" where tenant=$1 and shipment=$2 and status not in ('VERIFIED','FAILED_PERMANENT')`,
        [t, shipment],
      );
      if (
        pending.rowCount &&
        !(input.kind === "opt-out" && name.startsWith("chat_"))
      )
        throw Error("BLOCKED");
      const id = uuid();
      await c.query(
        `insert into "ActionExecution"(id,tenant,shipment,operation,revision,kind,"authorization",key,digest,payload,status,deadline) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING',clock_timestamp()+interval '10 minutes')`,
        [
          id,
          t,
          shipment,
          name,
          revision,
          input.kind,
          authorization,
          key,
          digest,
          this.seal(body, id),
        ],
      );
      await enqueue(c, t, "action", id);
      await c.query(
        `update "Job" set maximum=$3 where tenant=$1 and kind='action' and ref=$2`,
        [t, id, this.p.client.budget],
      );
      await recordTimelineEvent(c, t, shipment, "action", "PENDING", id);
      return id;
    };
    return tx ? create(tx) : this.p.db.tx(create);
  }
  private async checkpoint(
    j: Job,
    r: Row,
    status: string,
    reason: string,
    evidence?: string,
    delay?: number,
  ) {
    await this.p.db.tx(async (c) => {
      await guard(c, j);
      if (reason === "AUTH")
        await c.query('update "Tenant" set blocked=now() where id=$1', [
          r.tenant,
        ]);
      const waiting = delay !== undefined;
      const update = await c.query(
        `update "ActionExecution" set status=$3,reason=$4,evidence=coalesce($5,evidence),
 verified=case when $3='VERIFIED' then clock_timestamp() end,
 "nextCheck"=clock_timestamp()+$6*interval '1 millisecond',
 checks=checks+case when $3='UNKNOWN' and $4<>'throttle' then 1 else 0 end
 where tenant=$1 and id=$2 and status=$7`,
        [r.tenant, r.id, status, reason, evidence, delay, r.status],
      );
      if (!update.rowCount) throw Error("STATE");
      await recordTimelineEvent(
        c,
        r.tenant,
        r.shipment,
        "action",
        status,
        r.id,
      );
      await recordTimelineEvent(
        c,
        r.tenant,
        r.shipment,
        "attempt",
        reason,
        r.id + "_" + r.attempts + "_" + r.checks + "_" + j.generation,
      );
      if (status === "VERIFIED") {
        const plan = (
          await c.query(
            `select p.conversation,p.evidence from "ResolutionPlan" p join "ResolutionStep" s on (s.tenant,s.plan)=(p.tenant,p.id) where s.tenant=$1 and s.execution=$2 and p.status='EXECUTING' and exists(select 1 from "ResolutionStep" n where n.tenant=s.tenant and n.plan=s.plan and n.ordinal=s.ordinal+1)`,
            [r.tenant, r.id],
          )
        ).rows[0];
        const v = plan
          ? await session(c, r.tenant, plan.conversation)
          : undefined;
        await c.query(
          `update "ResolutionStep" set status='VERIFIED',verified=clock_timestamp() where tenant=$1 and execution=$2`,
          [r.tenant, r.id],
        );
        if (v)
          await new Resolutions(
            this.p,
            this.master,
            new Vault(this.master),
          ).advance(c, v, plan.evidence, true);
        if (r.kind === "opt-out")
          await c.query(
            'update "CustomerOptOut" set synced=coalesce(synced,now()) where tenant=$1 and shipment=$2',
            [r.tenant, r.shipment],
          );
      }
      if (waiting) {
        if (status === "UNKNOWN" && j.kind !== "reconcile") {
          await enqueue(c, r.tenant, "reconcile", r.id);
          await c.query(
            `update "Job" set status='RETRY_WAIT',available=clock_timestamp()+$3*interval '1 millisecond' where tenant=$1 and kind='reconcile' and ref=$2 and status='READY'`,
            [r.tenant, r.id, delay],
          );
        } else {
          await scheduleRetry(c, j, reason, delay, false);
          return;
        }
      }
      await completeJob(c, j);
    });
  }
  private async mark(j: Job, r: Row, baseline: string) {
    await this.p.db.tx(async (c) => {
      await guard(c, j);
      const args = [r.tenant, r.shipment];
      await c.query(
        'select id from "Shipment" where tenant=$1 and id=$2 for update',
        args,
      );
      const conflict = await c.query(
        `select 1 from "ActionExecution" where tenant=$1 and shipment=$2 and id<>$3 and status in ('IN_FLIGHT','UNKNOWN','VERIFY_PENDING','NEEDS_REVIEW')`,
        [...args, r.id],
      );
      if (conflict.rowCount) throw Error("BLOCKED");
      if (r.operation.startsWith("chat_")) {
        const ok = await c.query(
          `select v.channel from "ResolutionStep" s join "ResolutionPlan" p on (s.tenant,s.plan)=(p.tenant,p.id)
 join "Conversation" v on (p.tenant,p.conversation)=(v.tenant,v.id)
 join "RescueCase" rc on (v.tenant,v.rescue)=(rc.tenant,rc.id)
 join "NDREvent" n on (rc.tenant,rc.event)=(n.tenant,n.id)
 join "ConversationTurn" t on (p.tenant,p.evidence,p.conversation)=(t.tenant,t.id,t.conversation)
 where s.tenant=$1 and s.execution=$2 and s.id=$3 and s.kind=$4 and rc.shipment=$5 and p.revision=$6
 and p.confirmed is not null and p.consent is not null and p.status='EXECUTING' and s.status='EXECUTING' and t.status='WAITING_EXECUTION'
 and not exists(select 1 from "ResolutionStep" earlier where earlier.tenant=s.tenant and earlier.plan=s.plan and earlier.ordinal<s.ordinal and earlier.status<>'VERIFIED')
 and ((s.kind='opt-out' and p.consent='STOP') or (p.fence=v.fence and p.revision=v.revision and v.owner='BOT' and v.state='EXECUTING' and n.status='open' and rc.status='READY_FOR_CONVERSATION'
 and not exists(select 1 from "ConversationTurn" later where later.tenant=t.tenant and later.conversation=t.conversation and later.ordinal>t.ordinal and later.outcome is distinct from 'DUPLICATE'))) for update of v`,
          [r.tenant, r.id, r.authorization, r.kind, r.shipment, r.revision],
        );
        if (!ok.rowCount) throw Error("STALE");
        if (ok.rows[0].channel === "web" && r.kind === "reattempt") {
          const action = this.read(r);
          if (
            action.kind === "reattempt" &&
            !availableSlots(action.body.date, this.p.client.now()).includes(
              action.body.slot,
            )
          )
            throw Error("INVALID_DATE");
        }
      }
      if (
        r.kind !== "opt-out" &&
        (
          await c.query(
            'select 1 from "CustomerOptOut" where tenant=$1 and shipment=$2',
            args,
          )
        ).rowCount
      )
        throw Error("STALE");
      const marked = await c.query(
        `update "ActionExecution" set baseline=coalesce(baseline,$3),status='IN_FLIGHT',dispatched=clock_timestamp(),attempts=attempts+1,"nextCheck"=clock_timestamp()
 where tenant=$1 and id=$2 and status=$4 and deadline>clock_timestamp() and not exists(select 1 from "Tenant" where id=$1 and blocked is not null)`,
        [r.tenant, r.id, baseline, r.status],
      );
      if (!marked.rowCount) throw Error("BLOCKED");
      await recordTimelineEvent(
        c,
        r.tenant,
        r.shipment,
        "action",
        "IN_FLIGHT",
        r.id,
      );
      await recordTimelineEvent(
        c,
        r.tenant,
        r.shipment,
        "attempt",
        "DISPATCH",
        r.id + "_" + (r.attempts + 1),
      );
      await guard(c, j);
    });
    r.status = "IN_FLIGHT";
    r.baseline ??= baseline;
    r.attempts++;
  }
  private async dispatch(
    j: Job,
    r: Row,
    input: Action,
    before: Snapshot,
    replay = false,
  ) {
    const client = this.p.client.forJob(j.signal);
    let marked = false;
    try {
      await client.write(r.awb, input, {
        idempotencyKey: r.key,
        operationId: r.operation,
        beforeSend: async () => {
          validate(input, client.now());
          await this.mark(
            j,
            r,
            JSON.stringify(before.timeline.map((e) => e.id)),
          );
          marked = true;
        },
      });
    } catch (e) {
      if (e instanceof Error && e.message === "LEASE_LOST") throw e;
      if (e instanceof TmsError && e.category === "auth")
        return this.checkpoint(j, r, "NEEDS_REVIEW", "AUTH");
      if (e instanceof TmsError && e.category === "throttle")
        return this.checkpoint(
          j,
          r,
          replay ? "UNKNOWN" : "PENDING",
          "throttle",
          undefined,
          // A retry repeats preflight reads. Give several slots time to free up.
          Math.max(e.retryMs || 0, 15000),
        );
      if (e instanceof TmsError && e.status === 409)
        return this.checkpoint(j, r, "NEEDS_REVIEW", "KEY_CONFLICT");
      if (!marked) {
        const reason = e instanceof Error ? e.message : "";
        if (!["STALE", "INVALID_DATE", "BLOCKED"].includes(reason)) throw e;
        return this.checkpoint(
          j,
          r,
          replay || reason === "BLOCKED" ? "NEEDS_REVIEW" : "FAILED_PERMANENT",
          reason,
        );
      }
      if (
        !replay &&
        e instanceof TmsError &&
        [400, 404, 422].includes(e.status)
      )
        return this.checkpoint(
          j,
          r,
          "FAILED_PERMANENT",
          classifyEvidence(r, undefined, input, true).reason,
        );
      await this.p.db.tx(async (c) => {
        await guard(c, j);
        await recordTimelineEvent(
          c,
          r.tenant,
          r.shipment,
          "attempt",
          e instanceof TmsError && e.category === "server"
            ? "PROVIDER_ERROR"
            : "TIMEOUT_OR_LOST_RESPONSE",
          r.id + "_" + r.attempts + "_" + j.generation,
        );
      });
      return this.reconcileAction(
        j,
        r,
        !replay && e instanceof TmsError && e.category === "server",
      );
    }
    this.afterSend?.();
    await this.reconcileAction(j, r, false, true);
  }
  async reconcileAction(
    j: Job,
    r: Row,
    canReplay = true,
    ack = false,
  ): Promise<void> {
    await this.p.db.tx(async (c) => {
      await guard(c, j);
      await recordTimelineEvent(
        c,
        r.tenant,
        r.shipment,
        "attempt",
        "RECONCILE",
        r.id + "_" + j.generation + "_" + r.attempts,
      );
    });
    if (r.status === "IN_FLIGHT" || r.status === "VERIFY_PENDING") {
      await this.p.db.tx(async (c) => {
        await guard(c, j);
        await c.query(
          `update "ActionExecution" set status='UNKNOWN',"nextCheck"=clock_timestamp() where tenant=$1 and id=$2`,
          [r.tenant, r.id],
        );
        await recordTimelineEvent(
          c,
          r.tenant,
          r.shipment,
          "action",
          ack ? "VERIFY_PENDING" : "UNKNOWN",
          r.id,
        );
        await guard(c, j);
      });
      r.status = "UNKNOWN";
    }
    let snap: Snapshot;
    try {
      snap = await this.p.client.forJob(j.signal).getShipment(r.awb);
    } catch (e) {
      if (e instanceof TmsError && e.category === "auth")
        return this.checkpoint(j, r, "NEEDS_REVIEW", "AUTH");
      const throttle = e instanceof TmsError && e.category === "throttle";
      if (!throttle && r.checks >= 2)
        return this.checkpoint(j, r, "NEEDS_REVIEW", "READ_EXHAUSTED");
      return this.checkpoint(
        j,
        r,
        "UNKNOWN",
        throttle ? "throttle" : "READ_PENDING",
        undefined,
        throttle ? e.retryMs : backoff(r.checks),
      );
    }
    const input = this.read(r, false);
    const result = classifyEvidence(r, snap, input);
    if (result.status === "VERIFIED")
      return this.checkpoint(
        j,
        r,
        "VERIFIED",
        result.reason,
        this.hash(result.id),
      );
    if (
      result.status === "CONFLICT" ||
      result.status === "INCONCLUSIVE" ||
      r.checks >= 2
    )
      return this.checkpoint(j, r, "NEEDS_REVIEW", result.reason);
    if (
      canReplay &&
      result.reason === "NO_NEW_EVENT" &&
      !effect(snap, input) &&
      (input.kind === "opt-out" ||
        (eligible(snap.status) && !snap.opted_out)) &&
      r.attempts < Math.min(2, this.p.client.budget) &&
      this.p.client.replayMs > 0 &&
      Date.now() - r.created.getTime() < this.p.client.replayMs
    ) {
      if (
        input.kind === "address" &&
        !(await this.p.client.forJob(j.signal).checkPincode(input.body.pincode))
          .serviceable
      )
        return this.checkpoint(j, r, "NEEDS_REVIEW", "PIN");
      return this.dispatch(j, r, input, snap, true);
    }
    return this.checkpoint(
      j,
      r,
      "UNKNOWN",
      result.reason,
      undefined,
      backoff(r.checks),
    );
  }
  async executeAction(j: Job) {
    if (!["action", "reconcile"].includes(j.kind) || j.tenant !== this.p.tenant)
      throw Error("SCOPE");
    const r = await this.p.db.tx(async (c) => {
      await guard(c, j);
      return (
        await c.query<Row & { expired: boolean; blocked: boolean }>(
          `select a.*,s.awb,a.deadline<=clock_timestamp() expired,t.blocked is not null blocked from "ActionExecution" a join "Shipment" s on (a.tenant,a.shipment)=(s.tenant,s.id) join "Tenant" t on t.id=a.tenant where a.tenant=$1 and a.id=$2`,
          [j.tenant, j.ref],
        )
      ).rows[0];
    });
    if (r)
      await this.p.db.tx(async (c) => {
        await guard(c, j);
        await recordTimelineEvent(
          c,
          r.tenant,
          r.shipment,
          "attempt",
          "JOB_CLAIM",
          j.id + "_" + j.generation,
        );
      });
    if (!r || (!uncertain.includes(r.status) && r.status !== "PENDING"))
      return this.p.db.tx((c) => completeJob(c, j));
    if (!r.deadline || r.expired || r.blocked)
      return this.checkpoint(
        j,
        r,
        "NEEDS_REVIEW",
        r.blocked ? "AUTH" : "DEADLINE",
      );
    let input: Action;
    try {
      input = this.read(r, false);
    } catch {
      return this.checkpoint(j, r, "NEEDS_REVIEW", "PAYLOAD");
    }
    if (uncertain.includes(r.status))
      return this.reconcileAction(j, r, r.status === "IN_FLIGHT");
    const client = this.p.client.forJob(j.signal);
    try {
      validate(input, client.now());
      if (
        input.kind === "address" &&
        !(await client.checkPincode(input.body.pincode)).serviceable
      )
        return this.checkpoint(j, r, "FAILED_PERMANENT", "PIN");
      const before = await client.getShipment(r.awb);
      if (
        (input.kind !== "opt-out" &&
          (!eligible(before.status) || before.opted_out)) ||
        effect(before, input) ||
        (input.kind === "payment-mode" &&
          before.payment_mode !== undefined &&
          before.payment_mode !== "COD") ||
        before.timeline.some((e) => e.idempotency_key === r.key)
      )
        return this.checkpoint(
          j,
          r,
          "NEEDS_REVIEW",
          effect(before, input) ? "PREEXISTING" : "INELIGIBLE",
        );
      return this.dispatch(j, r, input, before);
    } catch (e) {
      if (e instanceof Error && e.message === "INVALID_DATE")
        return this.checkpoint(j, r, "FAILED_PERMANENT", "INVALID_DATE");
      if (e instanceof TmsError && e.category === "auth")
        return this.checkpoint(j, r, "NEEDS_REVIEW", "AUTH");
      if (e instanceof TmsError && e.category === "throttle")
        return this.checkpoint(
          j,
          r,
          "PENDING",
          "throttle",
          undefined,
          Math.max(e.retryMs || 0, 15000),
        );
      throw e;
    }
  }
}
