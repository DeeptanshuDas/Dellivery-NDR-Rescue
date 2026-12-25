import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { validate, action, token, type Snapshot, type Action } from "contracts";
import {
  uuid,
  lock,
  enqueue,
  recordTimelineEvent,
  guard,
  completeJob,
  type Job,
} from "database";
import { TmsError } from "tms-client";
import { Pipeline, eligible } from "./ingestion";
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
  awb: string;
};
const uncertain = ["IN_FLIGHT", "UNKNOWN", "VERIFY_PENDING"];
export function verifyAction(
  row: Pick<Row, "baseline" | "key" | "kind">,
  snapshot: Snapshot,
) {
  if (!row.baseline) return;
  const seen = z.array(token).parse(JSON.parse(row.baseline));
  const matches = snapshot.timeline.filter(
    (e) =>
      e.applied === true &&
      e.action === row.kind &&
      e.idempotency_key === row.key &&
      !seen.includes(e.id),
  );
  if (matches.length === 1) return matches[0].id;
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
  private read(r: Row): Action {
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
    return validate(JSON.parse(plain), this.p.client.now());
  }
  async createAuthorizedAction(value: Operation) {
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
    return this.p.db.tx(async (c) => {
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
      if (pending.rowCount) throw Error("BLOCKED");
      const id = uuid();
      await c.query(
        `insert into "ActionExecution"(id,tenant,shipment,operation,revision,kind,"authorization",key,digest,payload,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING')`,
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
      await recordTimelineEvent(c, t, shipment, "action", "PENDING", id);
      return id;
    });
  }
  private async transition(
    j: Job,
    r: Row,
    status: string,
    finish = false,
    baseline?: string,
    evidence?: string,
  ) {
    await this.p.db.tx(async (c) => {
      await guard(c, j);
      const result = await c.query(
        `update "ActionExecution" set status=$3,baseline=coalesce($4,baseline),evidence=coalesce($5,evidence),attempts=attempts+case when $3='IN_FLIGHT' then 1 else 0 end where tenant=$1 and id=$2 and status=$6`,
        [j.tenant, j.ref, status, baseline, evidence, r.status],
      );
      if (!result.rowCount) throw Error("STATE");
      await recordTimelineEvent(
        c,
        j.tenant,
        r.shipment,
        "action",
        status,
        r.id,
      );
      if (finish) await completeJob(c, j);
    });
    r.status = status;
    if (baseline) r.baseline = baseline;
  }
  async reconcileAction(j: Job, r: Row) {
    if (r.status === "IN_FLIGHT") await this.transition(j, r, "UNKNOWN");
    let evidence: string | undefined;
    try {
      evidence = verifyAction(r, await this.p.client.getShipment(r.awb));
    } catch {}
    if (evidence)
      return this.transition(
        j,
        r,
        "VERIFIED",
        true,
        undefined,
        this.hash(evidence),
      );
    if (j.attempts >= 3) return this.transition(j, r, "NEEDS_REVIEW", true);
    throw Error("EVIDENCE_PENDING");
  }
  async executeAction(j: Job) {
    if (j.kind !== "action" || j.tenant !== this.p.tenant) throw Error("SCOPE");
    const r = await this.p.db.tx(async (c) => {
      await guard(c, j);
      return (
        await c.query<Row>(
          `select a.*,s.awb from "ActionExecution" a join "Shipment" s on s.id=a.shipment and s.tenant=a.tenant where a.tenant=$1 and a.id=$2`,
          [j.tenant, j.ref],
        )
      ).rows[0];
    });
    if (uncertain.includes(r.status)) return this.reconcileAction(j, r);
    if (r.status !== "PENDING") throw Error("STATE");
    let input: Action;
    try {
      input = this.read(r);
    } catch {
      return this.transition(j, r, "NEEDS_REVIEW", true);
    }
    const client = this.p.client;
    if (
      input.kind === "address" &&
      !(await client.checkPincode(input.body.pincode)).serviceable
    )
      return this.transition(j, r, "FAILED_PERMANENT", true);
    const before = await client.getShipment(r.awb);
    if (
      !eligible(before.status) ||
      before.timeline.some((e) => e.idempotency_key === r.key)
    )
      return this.transition(j, r, "NEEDS_REVIEW", true);
    try {
      validate(input, client.now());
    } catch {
      return this.transition(j, r, "FAILED_PERMANENT", true);
    }
    await this.transition(
      j,
      r,
      "IN_FLIGHT",
      false,
      JSON.stringify(before.timeline.map((e) => e.id)),
    );
    try {
      await client.write(r.awb, input, {
        idempotencyKey: r.key,
        operationId: r.operation,
      });
    } catch (e) {
      if (
        e instanceof TmsError &&
        [400, 401, 403, 404, 422].includes(e.status) &&
        !e.ambiguous
      )
        return this.transition(j, r, "FAILED_PERMANENT", true);
      return this.reconcileAction(j, r);
    }
    this.afterSend?.();
    await this.transition(j, r, "VERIFY_PENDING");
    await this.reconcileAction(j, r);
  }
}
