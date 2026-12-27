import {
  claimDueJobs,
  completeJob,
  guard,
  recoverExpiredJobs,
  renew,
  scheduleRetry,
  backoff,
  type Job,
  session,
  save,
  message,
  recordTimelineEvent,
  type Tx,
  type Session,
} from "database";
import { type Decision, opening, type Memory } from "rescue-agent";
import { type Language } from "contracts";
import { cancelReminder, schedule, type Conversations } from "./conversation";
import { escalate } from "./resolution";

async function interrupt(c: Tx, v: Session) {
  await cancelReminder(c, v, "TAKEOVER");
  await c.query(
    `update "ActionExecution" a set status='FAILED_PERMANENT',reason='STALE' from "ResolutionStep" s join "ResolutionPlan" p on (s.tenant,s.plan)=(p.tenant,p.id)
 where (a.tenant,a.id)=(s.tenant,s.execution) and p.tenant=$1 and p.conversation=$2 and p.status='EXECUTING' and a.status='PENDING' and a.kind<>'opt-out' and a.dispatched is null`,
    [v.tenant, v.id],
  );
  await c.query(
    `update "ResolutionPlan" set status='SUPERSEDED' where tenant=$1 and conversation=$2 and status='AWAITING_CONFIRMATION'`,
    [v.tenant, v.id],
  );
  await c.query(
    `update "ConversationTurn" set status='COMPLETED',completed=now(),outcome='TAKEOVER' where tenant=$1 and conversation=$2 and status in ('PROCESSING','RECEIVED')`,
    [v.tenant, v.id],
  );
}
export async function ownership(
  service: Conversations,
  id: string,
  mode: "claim" | "resume" | "transfer",
  auth?: {
    actor: string;
    version: number;
    sequence?: number;
    proposal?: Decision;
    supervisor: boolean;
  },
) {
  const { db, tenant } = service.p;
  return db.tx(async (c) => {
    const v = await session(c, tenant, id);
    if (
      v.suppressed ||
      !v.eligible ||
      ["CLOSED", "RESOLVED", "OPTED_OUT"].includes(v.state)
    )
      throw Error("INELIGIBLE");
    if (auth && auth.version !== v.fence) throw Error("STALE");
    if (v.assignee && mode !== "transfer" && v.assignee !== auth?.actor)
      throw Error("STALE");
    if (auth?.sequence !== undefined && v.sequence !== auth.sequence)
      throw Error("STALE");
    if (mode === "transfer") {
      if (!auth?.supervisor || v.owner !== "HUMAN") throw Error("INELIGIBLE");
      v.fence++;
    } else if (mode === "resume") {
      if (
        v.owner !== "HUMAN" ||
        (
          await c.query(
            `select id from "ActionExecution" where tenant=$1 and shipment=$2 and status not in ('VERIFIED','FAILED_PERMANENT') union all select id from "ConversationTurn" where tenant=$1 and conversation=$3 and status='WAITING_EXECUTION'`,
            [tenant, v.shipment, id],
          )
        ).rowCount
      )
        throw Error("INELIGIBLE");
      await c.query(
        `update "Escalation" set active=null,updated=now(),status='RESUMED' where tenant=$1 and conversation=$2 and status in ('OPEN','CLAIMED')`,
        [tenant, id],
      );
      v.owner = "BOT";
      v.fence++;
      v.state = "COLLECTING_INFORMATION";
    } else {
      if (auth && v.owner === "HUMAN") throw Error("STALE");
      if (v.owner === "HUMAN") return { owner: v.owner, fence: v.fence };
      await interrupt(c, v);
      const priorFence = v.fence;
      await escalate(c, v, "TAKEOVER");
      if (v.fence === priorFence) v.fence++;
      await c.query(
        `update "Escalation" set owner='HUMAN',updated=now(),status='CLAIMED' where tenant=$1 and conversation=$2 and status='OPEN'`,
        [tenant, id],
      );
      v.owner = "HUMAN";
      v.state = "HUMAN_REVIEW";
    }
    v.version++;
    const { trusted, needAddress } = service.vault.open<Memory>(id, v.context);
    v.context = service.vault.seal(id, { trusted, needAddress });
    if (auth) {
      await c.query(
        'update "Assignment" set ended=clock_timestamp() where tenant=$1 and conversation=$2 and ended is null',
        [tenant, id],
      );
      if (mode !== "resume")
        await c.query(
          'insert into "Assignment"(id,tenant,conversation,actor,version) values(gen_random_uuid(),$1,$2,$3,$4)',
          [tenant, id, auth.actor, v.fence],
        );
      await c.query(
        'update "Conversation" set assignee=$3 where tenant=$1 and id=$2',
        [tenant, id, mode === "resume" ? null : auth.actor],
      );
      if (auth.proposal) {
        const d = auth.proposal;
        if (
          mode !== "resume" ||
          d.state !== "AWAITING_CONFIRMATION" ||
          d.consent ||
          !d.reply ||
          !d.actions
        )
          throw Error("INELIGIBLE");
        v.state = d.state;
        v.context = service.vault.seal(id, d.memory);
        await service.exec.persist(c, v, "", d);
        await message(c, v, service.vault, "AGENT", d.reply, "confirm");
      }
    }
    await save(c, v);
    await recordTimelineEvent(
      c,
      tenant,
      v.shipment,
      "chat",
      mode.toUpperCase(),
      id + "_" + v.fence,
    );
    return { owner: v.owner, fence: v.fence };
  });
}

const unanswered = (v: Session) =>
  v.eligible &&
  !v.turns &&
  !v.suppressed &&
  v.owner === "BOT" &&
  v.state === "CONTACTED" &&
  ["web", "external"].includes(v.channel);
async function deliver(service: Conversations, j: Job) {
  const { db, tenant } = service.p;
  await db.tx(async (c) => {
    const v = await session(c, tenant, j.ref);
    const cycle = (
      await c.query(
        `select * from "Reminder" where tenant=$1 and conversation=$2 order by due desc limit 1 for update`,
        [tenant, v.id],
      )
    ).rows[0];
    await guard(c, j);
    const silence = j.kind === "silence";
    if (
      !cycle ||
      !unanswered(v) ||
      cycle.status !== (silence ? "SENT" : "PENDING")
    ) {
      if (!unanswered(v)) await cancelReminder(c, v, "INELIGIBLE");
      return completeJob(c, j);
    }
    if (silence) {
      v.state = "NO_RESPONSE";
      await escalate(c, v, "NO_RESPONSE");
    } else {
      const external = v.channel === "external";
      await message(
        c,
        v,
        service.vault,
        "AGENT",
        opening(v.language as Language, "UNKNOWN"),
        "REMINDER",
        cycle.id,
      );
      await c.query(
        `update "Reminder" set status=$3,sent=case when $3='SENT' then clock_timestamp() end where tenant=$1 and id=$2`,
        [tenant, cycle.id, external ? "QUEUED" : "SENT"],
      );
      if (!external)
        await schedule(
          c,
          v,
          "silence",
          service.options.observation ?? service.options.delay ?? 120,
        );
    }
    await save(c, v);
    await recordTimelineEvent(
      c,
      tenant,
      v.shipment,
      "chat",
      j.kind.toUpperCase(),
      cycle.id,
    );
    await completeJob(c, j);
  });
}

async function outbox(service: Conversations, j: Job) {
  const { db, tenant } = service.p,
    adapter = service.options.delivery;
  const args = [tenant, j.ref];
  const row = (
    await db.query(
      'select conversation from "Message" where tenant=$1 and id=$2',
      args,
    )
  ).rows[0];
  const work = await db.tx(async (c) => {
    const v = await session(c, tenant, row.conversation);
    const m = (
      await c.query(
        'select * from "Message" where tenant=$1 and id=$2 for update',
        args,
      )
    ).rows[0];
    await guard(c, j);
    if (!["QUEUED", "HANDOFF"].includes(m.delivery)) return completeJob(c, j);
    const interrupted = m.delivery === "HANDOFF";
    const ok =
      v.channel === "external" &&
      (m.redacted === "STOP" ||
        (!v.suppressed &&
          v.owner !== "HUMAN" &&
          m.sequence === v.sequence &&
          (m.sequence === 1 || m.redacted === "REMINDER"
            ? unanswered(v)
            : v.eligible || v.state === "RESOLVED")));
    if (!ok && !interrupted) {
      await c.query(
        `update "Message" set delivery='CANCELLED' where tenant=$1 and id=$2`,
        args,
      );
      if (m.redacted === "REMINDER") await cancelReminder(c, v, "INELIGIBLE");
      return completeJob(c, j);
    }
    await c.query(
      `update "Message" set delivery='HANDOFF' where tenant=$1 and id=$2`,
      args,
    );
    await guard(c, j);
    return { v, m, ok, interrupted };
  });
  if (!work) return;
  const { m, ok, interrupted } = work;
  let receipt: string | null | undefined;
  try {
    if (interrupted) receipt = await adapter?.receipt?.(j.ref);
    if (!receipt && ok && adapter && (!interrupted || adapter.deduplicates)) {
      const stillAllowed = await db.tx(async (c) => {
        const current = await session(c, tenant, m.conversation);
        await guard(c, j);
        return (
          m.redacted === "STOP" ||
          (current.fence === work.v.fence &&
            current.sequence === m.sequence &&
            !current.suppressed &&
            current.owner !== "HUMAN" &&
            (current.eligible || current.state === "RESOLVED"))
        );
      });
      if (stillAllowed)
        receipt = await adapter.send(
          j.ref,
          m.conversation,
          service.vault.open(j.ref, m.encrypted),
        );
    }
  } catch {
    /* acknowledgement may have been lost */
  }
  await db.tx(async (c) => {
    const v = await session(c, tenant, m.conversation);
    await guard(c, j);
    if (
      !receipt &&
      j.failures + 1 < j.maximum &&
      (adapter?.receipt || (adapter?.deduplicates && ok))
    ) {
      await scheduleRetry(c, j, "RECEIPT_PENDING", backoff(j.failures));
      return;
    }
    await c.query(
      `update "Message" set delivery=$3,receipt=$4,accepted=case when $3='ACCEPTED' then clock_timestamp() end where tenant=$1 and id=$2`,
      [
        ...args,
        receipt ? "ACCEPTED" : "UNCERTAIN",
        receipt ? service.vault.digest(receipt) : null,
      ],
    );
    if (m.redacted === "REMINDER")
      await c.query(
        `update "Reminder" set status=$3,sent=case when $3='SENT' then clock_timestamp() end where tenant=$1 and id=$2`,
        [...args, receipt ? "SENT" : "UNCERTAIN"],
      );
    if (!receipt) {
      await escalate(c, v, "DELIVERY_UNCERTAIN");
      await save(c, v);
    } else if (unanswered(v)) {
      if (m.sequence === 1)
        await schedule(c, v, "reminder", service.options.delay ?? 120);
      if (m.redacted === "REMINDER")
        await schedule(c, v, "silence", service.options.observation ?? 120);
    }
    await recordTimelineEvent(
      c,
      tenant,
      v.shipment,
      "outbox",
      receipt ? "ACCEPTED" : "UNCERTAIN",
      j.ref,
    );
    await completeJob(c, j);
  });
}
export async function remind(service: Conversations) {
  const { db, tenant, lease } = service.p;
  await recoverExpiredJobs(db, tenant);
  const [j] = await claimDueJobs(db, tenant, lease, 1, undefined, [
    "reminder",
    "silence",
    "outbox",
  ]);
  if (!j) return;
  const timer = setInterval(
    () => void renew(db, j, lease).catch(() => false),
    lease / 3,
  );
  try {
    if (j.kind === "outbox") await outbox(service, j);
    else await deliver(service, j);
  } finally {
    clearInterval(timer);
  }
}
