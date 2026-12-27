import {
  type Tx,
  type Session,
  Vault,
  uuid,
  recordTimelineEvent,
} from "database";
import { action, type Action } from "contracts";
import { type Decision } from "rescue-agent";
import { Executor } from "../execution";
import type { Pipeline } from "../ingestion/ingestion";
import { z } from "zod";

export async function escalate(c: Tx, v: Session, reason: string) {
  const active = await c.query(
    'select id from "Escalation" where tenant=$1 and conversation=$2 and active=$3',
    [v.tenant, v.id, reason],
  );
  if (active.rowCount) return;
  v.owner = "REVIEW";
  v.fence++;
  await c.query(
    "insert into \"Escalation\"(id,tenant,conversation,reason,fence,active,owner,evidence) values($1,$2,$3,$4,$5,$4,'OPS',$3)",
    [uuid(), v.tenant, v.id, reason, v.fence],
  );
  await recordTimelineEvent(
    c,
    v.tenant,
    v.shipment,
    "chat",
    "REVIEW_" + reason,
    v.id + "_" + v.fence,
  );
}

export class Resolutions {
  constructor(
    private p: Pipeline,
    private master: string,
    private vault: Vault,
  ) {}
  async persist(c: Tx, v: Session, turn: string, d: Decision) {
    const t = v.tenant,
      confirm = d.consent === "CONFIRM";
    const payload = JSON.stringify(d.actions ?? []),
      digest = this.vault.digest(payload);
    let id: string;
    if (!confirm) {
      await c.query(
        `update "ResolutionPlan" set status='SUPERSEDED' where tenant=$1 and conversation=$2 and status in ('AWAITING_CONFIRMATION','DRAFT')`,
        [t, v.id],
      );
      if (!d.actions) return;
      id = uuid();
      await c.query(
        `insert into "ResolutionPlan"(id,tenant,conversation,revision,status,payload,digest,fence) values($1,$2,$3,$4,'AWAITING_CONFIRMATION',$5,$6,$7)`,
        [
          id,
          t,
          v.id,
          ++v.revision,
          this.vault.seal(id, d.actions),
          digest,
          v.fence,
        ],
      );
      await recordTimelineEvent(c, t, v.shipment, "chat", "PLAN", id);
    }
    if (!d.consent || !d.actions) return;
    const r = await c.query(
      `update "ResolutionPlan" set status='EXECUTING',consent=$4,confirmed=now(),evidence=$5 where tenant=$1 and conversation=$2 and revision=$3 and status='AWAITING_CONFIRMATION' and confirmed is null and digest=$6 and fence=$7 returning id`,
      [t, v.id, v.revision, d.consent, turn, digest, v.fence],
    );
    if (!r.rowCount) throw Error("CONSENT");
    id = r.rows[0].id;
    for (const [i, a] of d.actions.entries())
      await c.query(
        `insert into "ResolutionStep"(id,tenant,plan,ordinal,kind,status) values($1,$2,$3,$4,$5,'READY')`,
        [uuid(), t, id, i, a.kind],
      );
    await recordTimelineEvent(c, t, v.shipment, "chat", "CONFIRMED", id);
    await this.advance(c, v, turn, true);
  }
  // Re-enter after any crash. Only one step can be associated with a ledger entry.
  async advance(c: Tx, v: Session, turn: string, initial = false) {
    const t = v.tenant;
    const plan = (
      await c.query(
        `select * from "ResolutionPlan" where tenant=$1 and conversation=$2 and evidence=$3 and status='EXECUTING' for update`,
        [t, v.id, turn],
      )
    ).rows[0];
    if (!plan) throw Error("PLAN");
    const actions = z
      .array(action)
      .parse(this.vault.open(plan.id, plan.payload));
    if (this.vault.digest(JSON.stringify(actions)) !== plan.digest)
      throw Error("DIGEST");
    const steps = (
      await c.query(
        `select s.*,a.reason,a.status as result from "ResolutionStep" s left join "ActionExecution" a on (s.tenant,s.execution)=(a.tenant,a.id) where s.tenant=$1 and s.plan=$2 order by s.ordinal`,
        [t, plan.id],
      )
    ).rows;
    if (steps.length !== actions.length) throw Error("INCOMPLETE");
    const done: Action[] = [];
    for (const step of steps) {
      const input = actions[step.ordinal];
      if (step.result === "VERIFIED") {
        if (step.status !== "VERIFIED")
          await c.query(
            `update "ResolutionStep" set status='VERIFIED',verified=now() where tenant=$1 and id=$2`,
            [t, step.id],
          );
        done.push(input);
        continue;
      }
      if (
        step.execution &&
        !["FAILED_PERMANENT", "NEEDS_REVIEW"].includes(step.result)
      )
        return { wait: String(step.execution) };
      if (
        !step.execution &&
        step.status === "READY" &&
        (input.kind === "opt-out" ||
          (v.owner === "BOT" &&
            v.fence === plan.fence &&
            v.state === "EXECUTING" &&
            v.revision === plan.revision &&
            v.eligible &&
            !v.suppressed))
      ) {
        if (input.kind === "reattempt") input.body.note += " " + step.id;
        const op = {
          tenant: t,
          shipment: v.shipment,
          operation: "chat_" + v.rescue + "_" + plan.id + "_" + step.ordinal,
          revision: plan.revision,
          authorization: String(step.id),
          input,
        };
        const executor = new Executor(
          this.p,
          this.master,
          async (x) =>
            x.tenant === t &&
            x.authorization === step.id &&
            x.shipment === v.shipment &&
            x.operation === op.operation &&
            x.revision === plan.revision &&
            JSON.stringify(x.input) === JSON.stringify(input),
        );
        try {
          const id = await executor.createAuthorizedAction(op, c);
          await c.query(
            `update "ResolutionStep" set execution=$3,status='EXECUTING' where tenant=$1 and id=$2`,
            [t, step.id, id],
          );
          return { wait: id };
        } catch (e) {
          if (
            !(e instanceof Error) ||
            !["BLOCKED", "INVALID_DATE"].includes(e.message)
          )
            throw e;
          if (e.message === "INVALID_DATE") step.reason = "INVALID_DATE";
        }
      }
      await c.query(
        `update "ResolutionStep" set status=$3 where tenant=$1 and id=$2`,
        [
          t,
          step.id,
          step.reason === "INVALID_DATE" || step.status === "INVALID_DATE"
            ? "INVALID_DATE"
            : "NEEDS_REVIEW",
        ],
      );
      break;
    }
    if (initial) return {};
    const reason = steps[done.length]?.reason ?? steps[done.length]?.status;
    const ok = done.length === actions.length,
      status = ok ? "VERIFIED" : done.length ? "PARTIAL" : "NEEDS_REVIEW";
    await c.query(
      'update "ResolutionPlan" set status=$3 where tenant=$1 and id=$2',
      [t, plan.id, status],
    );
    if (ok && actions[0].kind === "opt-out")
      await c.query(
        'update "CustomerOptOut" set synced=now() where tenant=$1 and shipment=$2',
        [t, v.shipment],
      );
    await recordTimelineEvent(
      c,
      t,
      v.shipment,
      "chat",
      "PLAN_" + status,
      plan.id,
    );
    return { done, ok, reason };
  }
  async work(id: string) {
    const e = new Executor(this.p, this.master, async () => false);
    return this.p.work((j) => e.executeAction(j), id);
  }
}
