import { z } from "zod";
import { message, save, session, recordTimelineEvent, uuid } from "database";
import type { Identity, Language } from "contracts";
import { understand, plan, type Decision, type Memory } from "rescue-agent";
import type { Conversations } from "../orchestration/conversation";
import { ownership } from "../orchestration/operations";
import { eligible } from "../ingestion/ingestion";

const base = z.strictObject({ version: z.int().nonnegative() });
const text = z.string().trim().min(1).max(3000);
const writing = base.extend({ text, clientMessageId: z.uuid() });
export const operations = z.discriminatedUnion("op", [
  base.extend({ op: z.enum(["claim", "transfer"]) }),
  base.extend({
    op: z.literal("resume"),
    sequence: z.int(),
    proposal: z
      .strictObject({
        kind: z.enum(["address", "rto", "payment-mode", "reattempt"]),
        request: text,
      })
      .optional(),
  }),
  writing.extend({ op: z.enum(["messages", "notes"]) }),
  base.extend({
    op: z.literal("reveal"),
    reason: z.enum(["address-check", "customer-dispute"]),
  }),
]);
export async function perform(
  chat: Conversations,
  who: Identity,
  caseId: string,
  x: z.infer<typeof operations>,
) {
  if (
    who.role === "viewer" ||
    who.role === "customer" ||
    (x.op === "transfer" && who.role !== "supervisor")
  )
    throw Error("DENIED");
  const { db, tenant: t, client } = chat.p;
  const row = (
    await db.query(
      `select v.*,s.awb,e.source from "Conversation" v join "RescueCase" r on (r.tenant,r.id)=(v.tenant,v.rescue) join "Shipment" s on (s.tenant,s.id)=(r.tenant,r.shipment) join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event) where v.tenant=$1 and v.rescue=$2 and v.channel='web'`,
      [t, caseId],
    )
  ).rows[0];
  if (!row) throw Error("MISSING");
  const id = row.id,
    actor = who.actor,
    auth = { actor, version: x.version, supervisor: who.role === "supervisor" };
  if (x.op === "claim" || x.op === "transfer")
    return ownership(chat, id, x.op, auth);
  if (
    row.owner !== "HUMAN" ||
    row.assignee !== actor ||
    row.fence !== x.version
  )
    throw Error("STALE");
  if (x.op === "resume") {
    const fresh = await client.getShipment(row.awb);
    if (
      !eligible(fresh.status) ||
      fresh.opted_out ||
      !(await chat.p.matches(row.awb, row.source, "open"))
    )
      throw Error("INELIGIBLE");
    let proposal: Decision | undefined;
    // A correction made after a prior proposal cannot reuse that proposal's consent.
    const changed =
      !x.proposal && row.revision > 0
        ? (
            await db.query(
              `select m.id,m.encrypted from "Message" m
 where m.tenant=$1 and m.conversation=$2 and m.direction='CUSTOMER'
 and m.created>=(select min(started) from "Assignment" where tenant=$1 and conversation=$2
 and started>coalesce((select max(occurred) from "TimelineEvent" where tenant=$1 and kind='RESUME' and split_part(ref,'_',1)=$2),'-infinity'))
 order by sequence desc limit 1`,
              [t, id],
            )
          ).rows[0]
        : undefined;
    if (x.proposal || changed) {
      const request =
        x.proposal?.request ??
        chat.vault.open<string>(changed.id, changed.encrypted);
      const { trusted, needAddress } = chat.vault.open<Memory>(id, row.context);
      const extracted = await understand(request, row.language as Language, []);
      proposal = await plan(
        request,
        { ...extracted, language: row.language },
        { trusted, needAddress },
        client.now(),
        {
          prepaid: !!chat.options.policy?.prepaid,
          direct: false,
          enforceSlots: true,
        },
        async (pin) => (await client.checkPincode(pin)).serviceable,
      );
      if (
        x.proposal &&
        (proposal.actions?.length !== 1 ||
          proposal.actions[0].kind !== x.proposal.kind)
      )
        throw Error("INVALID");
      if (!x.proposal && proposal.state !== "AWAITING_CONFIRMATION")
        proposal = undefined;
    }
    return ownership(chat, id, "resume", {
      ...auth,
      proposal,
      sequence: x.sequence,
    });
  }
  return db.tx(async (c) => {
    const v = await session(c, t, id);
    if (
      v.fence !== x.version ||
      v.assignee !== actor ||
      v.owner !== "HUMAN" ||
      v.suppressed ||
      !v.eligible ||
      ["OPTED_OUT", "CLOSED", "RESOLVED"].includes(v.state)
    )
      throw Error("STALE");
    const key = uuid();
    if (x.op === "reveal") {
      const m = (
        await c.query(
          `select id,encrypted from "Message" where tenant=$1 and conversation=$2 and direction='CUSTOMER' order by sequence desc limit 1`,
          [t, id],
        )
      ).rows[0];
      if (!m) throw Error("INVALID");
      await recordTimelineEvent(
        c,
        t,
        v.shipment,
        "operator",
        "REVEAL_" + x.reason,
        id + "_" + v.fence + "_" + key,
      );
      return { text: chat.vault.open<string>(m.id, m.encrypted) };
    }
    if (!("clientMessageId" in x)) throw Error("INVALID");
    const note = x.op === "notes";
    if (
      !note &&
      /refund|discount|guarantee|free (delivery|shipping)|रिफंड|छूट|मुफ्त|தள்ளுபடி|இலவசம்/iu.test(
        x.text.normalize("NFKC"),
      )
    )
      throw Error("INVALID");
    const prior = (
      await c.query(
        note
          ? 'select id,actor,encrypted from "CaseNote" where tenant=$1 and conversation=$2 and id=$3'
          : 'select id,actor,encrypted from "Message" where tenant=$1 and conversation=$2 and "clientId"=$3',
        [t, id, x.clientMessageId],
      )
    ).rows[0];
    if (prior) {
      if (
        prior.actor !== actor ||
        chat.vault.open(prior.id, prior.encrypted) !== x.text
      )
        throw Error("STALE");
      return { accepted: true };
    }
    if (note)
      await c.query(
        'insert into "CaseNote"(id,tenant,conversation,actor,encrypted) values($1,$2,$3,$4,$5)',
        [
          x.clientMessageId,
          t,
          id,
          actor,
          chat.vault.seal(x.clientMessageId, x.text),
        ],
      );
    else {
      await message(c, v, chat.vault, "HUMAN", x.text, "SUPPORT", key);
      await c.query('update "Message" set actor=$2,"clientId"=$3 where id=$1', [
        key,
        actor,
        x.clientMessageId,
      ]);
      v.version++;
      await save(c, v);
    }
    await recordTimelineEvent(
      c,
      t,
      v.shipment,
      "operator",
      note ? "NOTE" : "REPLY",
      id + "_" + v.fence + "_" + key,
    );
    return { accepted: true };
  });
}
