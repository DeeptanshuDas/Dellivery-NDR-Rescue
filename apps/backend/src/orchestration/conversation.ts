import { setTimeout as sleep } from "node:timers/promises";
import { runtime } from "../diagnostics";
import { type Pipeline, eligible } from "../ingestion/ingestion";
import {
  type Session,
  type Tx,
  session,
  message,
  save,
  Vault,
  uuid,
  recordTimelineEvent,
  enqueue,
} from "database";
import { languages, type Language, type Event } from "contracts";
import {
  type Decision,
  type Options,
  type Policy,
  type Memory,
  opening,
  say,
  describe,
  understand,
  plan,
  signals,
  stop,
} from "rescue-agent";
import { Resolutions, escalate } from "./resolution";

type Channel = "eval" | "web" | "external";
export interface DeliveryAdapter {
  deduplicates: boolean;
  send: (id: string, conversation: string, text: string) => Promise<string>;
  receipt?: (id: string) => Promise<string | null>;
}
export interface Settings extends Options {
  onIntent?: (intents: string[]) => void;
  policy?: Policy;
  timeoutMs?: number;
  waitForWorker?: boolean;
  delay?: number;
  observation?: number;
  delivery?: DeliveryAdapter;
  resolutions?: Resolutions;
}
type Turn = {
  id: string;
  status: string;
  expected: number;
  generation: number;
  inbound: number;
  outbound: number | null;
  ordinal: number;
  source: string;
};
const terminal = [
  "OPTED_OUT",
  "CLOSED",
  "NO_RESPONSE",
  "RESOLVED",
  "HUMAN_REVIEW",
];
const scope = (v: Session) => [v.tenant, v.id];
const allowed = (v: Session) =>
  v.eligible &&
  !v.suppressed &&
  v.owner === "BOT" &&
  !terminal.includes(v.state);
export async function cancelReminder(c: Tx, v: Session, reason = "REPLY") {
  const cancelled = await c.query(
    `update "Reminder" set status='CANCELLED',reason=$3 where tenant=$1 and conversation=$2 and status in ('PENDING','QUEUED')`,
    [...scope(v), reason],
  );
  if (cancelled.rowCount)
    await recordTimelineEvent(
      c,
      v.tenant,
      v.shipment,
      "chat",
      "REMINDER_CANCELLED_" + reason,
      v.id,
    );
  await c.query(
    `update "Job" set status='CANCELLED',error=$3 where tenant=$1 and ref=$2 and kind in ('reminder','silence') and status in ('READY','RETRY_WAIT')`,
    [...scope(v), reason],
  );
}
export async function schedule(
  c: Tx,
  v: Session,
  kind: "reminder" | "silence",
  delay: number,
) {
  const m = (
    await c.query(
      `select id,coalesce(accepted,created) at_time from "Message" where tenant=$1 and conversation=$2 and (sequence=1 and $3='reminder' or redacted='REMINDER' and $3='silence') and delivery in ('VISIBLE','ACCEPTED') order by sequence desc limit 1`,
      [...scope(v), kind],
    )
  ).rows[0];
  if (!m || v.channel === "eval") return;
  if (kind === "reminder") {
    const inserted = await c.query(
      `insert into "Reminder"(id,tenant,conversation,initial,due) values($1,$2,$3,$4,$5::timestamptz+$6*interval '1 minute') on conflict do nothing`,
      [uuid(), ...scope(v), m.id, m.at_time, delay],
    );
    if (!inserted.rowCount) return;
  }
  const key = kind + ":" + m.id;
  await enqueue(c, v.tenant, kind, v.id, key);
  await c.query(
    `update "Job" set available=$3::timestamptz+$4*interval '1 minute' where tenant=$1 and dedupe=$2 and status='READY'`,
    [v.tenant, key, m.at_time, delay],
  );
}
export class Conversations {
  readonly vault: Vault;
  readonly exec: Resolutions;
  constructor(
    readonly p: Pipeline,
    master: string,
    readonly options: Settings = {},
  ) {
    this.vault = new Vault(master);
    this.exec = options.resolutions ?? new Resolutions(p, master, this.vault);
  }
  async start(
    awb: string,
    channel: Channel,
    bind?: (c: Tx) => Promise<void>,
    expectedSource?: string,
  ) {
    const { p } = this,
      t = p.tenant;
    if (channel === "external" && !this.options.delivery)
      throw Error("CHANNEL");
    const events = new Map<string, Event>();
    for await (const event of p.client.iterateNdrEvents({
      status: "open",
      awb,
      per_page: 50,
    })) {
      if (event.awb !== awb) throw Error("IDENTITY");
      const old = events.get(event.ndr_id);
      if (old && JSON.stringify(old) !== JSON.stringify(event))
        throw Error("AMBIGUOUS");
      events.set(event.ndr_id, event);
    }
    if (events.size !== 1) throw Error(events.size ? "AMBIGUOUS" : "MISSING");
    const event = [...events.values()][0];
    if (expectedSource && event.ndr_id !== expectedSource)
      throw Error("INELIGIBLE");
    const snapshot = await p.client.getShipment(awb);
    if (!eligible(snapshot.status) || snapshot.opted_out)
      throw Error("INELIGIBLE");
    const lang = languages
      .catch("en")
      .parse(event.customer?.preferred_language);
    return p.db.tx(async (c) => {
      await bind?.(c);
      const eid = await p.ingestNdrEvent(c, event, "open");
      const r = (
        await c.query(
          `select r.*,e.category from "RescueCase" r join "NDREvent" e on (r.tenant,r.event)=(e.tenant,e.id)
 where r.tenant=$1 and r.event=$2 and e.status='open' and r.status in ('QUEUED','READY_FOR_CONVERSATION')
 and not exists(select 1 from "CustomerOptOut" o where o.tenant=r.tenant and o.shipment=r.shipment) for update of r`,
          [t, eid],
        )
      ).rows[0];
      if (!r) throw Error("INELIGIBLE");
      const old = (
        await c.query(
          'select id,channel,expires>now() as valid from "Conversation" where tenant=$1 and rescue=$2',
          [t, r.id],
        )
      ).rows[0];
      if (old) {
        const v = await session(c, t, old.id);
        if (!old.valid || old.channel !== channel || !allowed(v) || v.turns)
          throw Error("INELIGIBLE");
        return { conversation_id: v.id, messages: await this.reply(c, v, 1) };
      }
      await c.query(
        `update "Job" set status='SUCCEEDED' where tenant=$1 and kind='enrich' and ref=$2 and status='READY'`,
        [t, eid],
      );
      await c.query(
        `update "RescueCase" set status='READY_FOR_CONVERSATION' where tenant=$1 and id=$2`,
        [t, r.id],
      );
      await c.query(
        'update "Shipment" set status=$3,verified=now() where tenant=$1 and id=$2',
        [t, r.shipment, snapshot.status],
      );
      const id = uuid(),
        memory: Memory = {
          trusted: snapshot.address,
          needAddress: r.category === "ADDRESS_ISSUE",
        };
      await c.query(
        `insert into "Conversation"(id,tenant,rescue,channel,language,state,context,expires) values($1,$2,$3,$4,$5,'CONTACTED',$6,now()+interval '24 hours')`,
        [id, t, r.id, channel, lang, this.vault.seal(id, memory)],
      );
      const v = await session(c, t, id);
      await message(
        c,
        v,
        this.vault,
        "AGENT",
        opening(lang, r.category),
        "OPEN_" + r.category,
      );
      await save(c, v);
      await recordTimelineEvent(c, t, v.shipment, "chat", "CONTACTED", id);
      if (channel === "web")
        await schedule(c, v, "reminder", this.options.delay ?? 120);
      return { conversation_id: id, messages: await this.reply(c, v, 1) };
    });
  }
  async reply(c: Tx, v: Session, n: number | null) {
    if (!n) return [];
    const row = (
      await c.query(
        'select id,encrypted from "Message" where tenant=$1 and conversation=$2 and sequence=$3',
        [...scope(v), n],
      )
    ).rows[0];
    return [{ text: this.vault.open<string>(row.id, row.encrypted) }];
  }
  async accept(
    id: string,
    raw: string,
    source: string,
    browser?: { clientMessageId: string; revision?: number; version?: number },
  ) {
    const t = this.p.tenant;
    return this.p.db.tx(async (c) => {
      const v = await session(c, t, id);
      const prior = (
        await c.query<Turn>(
          'select * from "ConversationTurn" where tenant=$1 and conversation=$2 and source=$3',
          [t, id, source],
        )
      ).rows[0];
      if (prior) {
        const original = (await this.reply(c, v, prior.inbound))[0].text;
        if (original === raw) return prior.id;
        if (!stop(raw)) throw Error("AMBIGUOUS");
        browser = undefined;
        source = this.vault.digest(uuid());
      }
      if (browser && !stop(raw)) {
        if (
          v.channel !== "web" ||
          !v.eligible ||
          v.suppressed ||
          ["CLOSED", "RESOLVED", "OPTED_OUT"].includes(v.state)
        )
          throw Error("INELIGIBLE");
        if (
          browser.version !== undefined &&
          (v.version !== browser.version || browser.revision !== v.revision)
        )
          throw Error("STALE");
        if (
          signals(raw.trim())[0] === "CONFIRM" &&
          v.state === "AWAITING_CONFIRMATION" &&
          (browser.revision !== v.revision || browser.version !== v.version)
        )
          throw Error("STALE");
      }
      if (
        !browser &&
        signals(raw.trim())[0] === "CONFIRM" &&
        (v.state === "EXECUTING" || v.state === "AWAITING_CONFIRMATION")
      ) {
        const last = (
          await c.query<Turn>(
            `select * from "ConversationTurn" where tenant=$1 and conversation=$2 and status<>'COMPLETED' order by ordinal desc limit 1`,
            [t, id],
          )
        ).rows[0];
        if (
          last &&
          signals((await this.reply(c, v, last.inbound))[0].text.trim())[0] ===
            "CONFIRM"
        )
          return last.id;
      }
      const tid = uuid(),
        seq = await message(c, v, this.vault, "CUSTOMER", raw, "CUSTOMER");
      await c.query(
        `insert into "ConversationTurn"(id,tenant,conversation,ordinal,source,inbound,status,expected) values($1,$2,$3,$4,$5,$6,'RECEIVED',$7)`,
        [tid, t, id, ++v.turns, source, seq, v.version],
      );
      if (browser)
        await c.query(
          'update "Message" set "clientId"=$4 where tenant=$1 and conversation=$2 and sequence=$3',
          [t, id, seq, browser.clientMessageId],
        );
      await cancelReminder(c, v, stop(raw) ? "STOP" : "REPLY");
      await recordTimelineEvent(c, t, v.shipment, "chat", "RECEIVED", tid);
      if (stop(raw) && !v.suppressed) {
        this.options.onIntent?.(["STOP"]);
        await c.query(
          'insert into "CustomerOptOut"(id,tenant,shipment,source) values($1,$2,$3,$4) on conflict do nothing',
          [uuid(), t, v.shipment, tid],
        );
        if (v.channel === "web" && v.assignee) {
          await c.query(
            'update "Assignment" set ended=clock_timestamp() where tenant=$1 and conversation=$2 and ended is null',
            [t, id],
          );
          await c.query(
            'update "Conversation" set assignee=null where tenant=$1 and id=$2',
            [t, id],
          );
        }
        v.fence++;
        v.version++;
        v.state = "OPTED_OUT";
        await c.query(
          `update "ActionExecution" set status='FAILED_PERMANENT',reason='STALE' where tenant=$1 and shipment=$2 and status='PENDING' and dispatched is null and kind<>'opt-out'`,
          [t, v.shipment],
        );
        const d: Decision = {
          state: "OPTED_OUT",
          memory: {},
          reason: "STOP",
          actions: [{ kind: "opt-out", body: {} }],
          consent: "STOP",
        };
        v.context = this.vault.seal(id, {});
        await this.exec.persist(c, v, tid, d);
        const ack = await message(
          c,
          v,
          this.vault,
          "AGENT",
          say(v.language as Language, "opt-out"),
          "STOP",
        );
        await c.query(
          `update "ConversationTurn" set status='WAITING_EXECUTION',outcome='STOP',outbound=$3 where tenant=$1 and id=$2`,
          [t, tid, ack],
        );
        await recordTimelineEvent(c, t, v.shipment, "chat", "OPTED_OUT", tid);
      } else if (
        v.state === "NO_RESPONSE" &&
        v.owner === "REVIEW" &&
        !v.suppressed &&
        v.eligible
      ) {
        v.state = "RECHECK";
        v.owner = "BOT";
        v.fence++;
        await c.query(
          `update "Escalation" set active=null,status='RESUMED',updated=now() where tenant=$1 and conversation=$2 and active='NO_RESPONSE'`,
          [t, id],
        );
      } else if (v.state === "EXECUTING" && allowed(v)) {
        // Fence immediately, even when extraction or quota is stalled.
        v.fence++;
        v.version++;
        v.state = "COLLECTING_INFORMATION";
        await c.query(
          `update "ActionExecution" a set status='FAILED_PERMANENT',reason='STALE' from "ResolutionStep" s join "ResolutionPlan" p on (s.tenant,s.plan)=(p.tenant,p.id)
 where (a.tenant,a.id)=(s.tenant,s.execution) and p.tenant=$1 and p.conversation=$2 and p.status='EXECUTING' and a.status='PENDING'`,
          [t, id],
        );
      } else if (!allowed(v)) {
        await c.query(
          `update "ConversationTurn" set status='COMPLETED',completed=now() where tenant=$1 and id=$2`,
          [t, tid],
        );
      }
      await save(c, v);
      return tid;
    });
  }
  private async finish(
    c: Tx,
    v: Session,
    turn: Turn,
    reply?: string,
    reason = "INTERRUPTED",
  ) {
    const n = reply
      ? await message(c, v, this.vault, "AGENT", reply, reason)
      : turn.outbound;
    await c.query(
      `update "ConversationTurn" set status='COMPLETED',outcome=$3,completed=now(),outbound=$4,lease=null where tenant=$1 and id=$2`,
      [v.tenant, turn.id, reason, n],
    );
    v.version++;
    await save(c, v);
    await recordTimelineEvent(
      c,
      v.tenant,
      v.shipment,
      "chat",
      v.state,
      turn.id,
    );
  }
  private async next(id: string) {
    return this.p.db.tx(async (c) => {
      const v = await session(c, this.p.tenant, id);
      const turn = (
        await c.query<Turn & { busy: boolean; outcome: string }>(
          `select *,lease>now() as busy from "ConversationTurn" where tenant=$1 and conversation=$2 and status<>'COMPLETED' order by (outcome='STOP') desc nulls last,ordinal limit 1 for update`,
          scope(v),
        )
      ).rows[0];
      if (!turn) return;
      if (turn.status === "WAITING_EXECUTION") {
        const result = await this.exec.advance(c, v, turn.id);
        if (result.wait) return { job: result.wait };
        const l = v.language as Language;
        if (turn.outcome === "STOP") {
          if (!result.ok) await escalate(c, v, "OPT_OUT_SYNC");
          await this.finish(c, v, turn, undefined, "STOP");
          return;
        }
        if (!allowed(v) || v.state !== "EXECUTING") {
          await this.finish(c, v, turn);
          return;
        }
        const done = result.done ?? [],
          onlyAddress = done.length === 1 && done[0].kind === "address";
        if (!result.ok) {
          if (onlyAddress)
            v.context = this.vault.seal(id, {
              trusted: done[0].body,
              addressDone: true,
            });
          if (result.reason === "INVALID_DATE") {
            v.state = "COLLECTING_INFORMATION";
            await this.finish(
              c,
              v,
              turn,
              say(l, "FUTURE_DELIVERY_REQUESTED"),
              "INVALID_DATE",
            );
            return;
          }
          v.state = "HUMAN_REVIEW";
          await escalate(c, v, done.length ? "PARTIAL" : "UNVERIFIED");
          await this.finish(
            c,
            v,
            turn,
            say(l, done.length ? "partial" : "review"),
            "REVIEW",
          );
        } else {
          v.state = onlyAddress ? "COLLECTING_INFORMATION" : "RESOLVED";
          v.context = this.vault.seal(
            id,
            onlyAddress ? { addressDone: true, trusted: done[0].body } : {},
          );
          if (!onlyAddress)
            await c.query(
              `update "RescueCase" set status='RESOLVED' where tenant=$1 and id=$2 and status='READY_FOR_CONVERSATION'`,
              [v.tenant, v.rescue],
            );
          const response =
            describe(l, done, true) +
            (onlyAddress ? " " + say(l, "FUTURE_DELIVERY_REQUESTED") : "");
          await this.finish(c, v, turn, response, "VERIFIED");
        }
        return;
      }
      if (!allowed(v)) {
        await this.finish(c, v, turn);
        return;
      }
      if (turn.busy) return;
      await c.query(
        `update "ConversationTurn" set status='PROCESSING',generation=generation+1,lease=now()+$3*interval '1 millisecond' where tenant=$1 and id=$2`,
        [v.tenant, turn.id, this.options.timeoutMs ?? 60000],
      );
      const raw = (await this.reply(c, v, turn.inbound))[0].text;
      const history = (
        await c.query(
          `select id,encrypted from "Message" where tenant=$1 and conversation=$2 and sequence<$3 and direction='CUSTOMER' order by sequence desc limit 4`,
          [...scope(v), turn.inbound],
        )
      ).rows
        .reverse()
        .map((r) => this.vault.open<string>(r.id, r.encrypted));
      return { turn, v, raw, history };
    });
  }
  async pump(id: string) {
    const item = await this.next(id);
    if (!item) return false;
    if (item.job) return this.exec.work(item.job);
    if (!item.turn) return false;
    const { v, raw, turn, history } = item;
    const l = v.language as Language,
      m = this.vault.open<Memory>(id, v.context);
    if (v.state === "RECHECK") {
      const row = (
        await this.p.db.query(
          `select s.awb,e.source from "RescueCase" r join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event) join "Shipment" s on (s.tenant,s.id)=(r.tenant,r.shipment) where r.tenant=$1 and r.id=$2`,
          [v.tenant, v.rescue],
        )
      ).rows[0];
      const fresh = await this.p.client.getShipment(row.awb);
      if (
        !eligible(fresh.status) ||
        fresh.opted_out ||
        !(await this.p.matches(row.awb, row.source, "open"))
      ) {
        await this.p.db.tx(async (c) => {
          const cur = await session(c, v.tenant, id);
          if (cur.fence !== v.fence || cur.state !== "RECHECK") return;
          cur.state = "CLOSED";
          await this.finish(c, cur, turn);
        });
        return true;
      }
    }
    const began = performance.now();
    const model = this.options.model;
    let called = false;
    const x = await understand(raw, l, history, {
      ...this.options,
      model: model
        ? async (prompt, signal) => {
            called = true;
            runtime.model_calls++;
            try {
              return await model(prompt, signal);
            } catch {
              runtime.model_errors++;
              throw Error("MODEL");
            }
          }
        : undefined,
    });
    runtime.agent_calls++;
    runtime.agent_ms += Math.round(performance.now() - began);
    if (x.confidence === "low") runtime.extraction_failures++;
    this.options.onIntent?.(x.intents);
    // A confirmation received before its offer was persisted is unrelated.
    if (turn.expected !== v.version && signals(raw)[0] === "CONFIRM")
      delete m.pending;
    const d = await plan(
      raw,
      x,
      m,
      this.p.client.now(),
      {
        ...(this.options.policy ?? { prepaid: false }),
        enforceSlots: v.channel === "web",
      },
      async (pin) => (await this.p.client.checkPincode(pin)).serviceable,
    );
    await this.p.db.tx(async (c) => {
      const cur = await session(c, v.tenant, id);
      const valid = await c.query(
        `select id from "ConversationTurn" where tenant=$1 and id=$2 and generation=$3 and status='PROCESSING' and lease>now() for update`,
        [v.tenant, turn.id, turn.generation + 1],
      );
      if (!valid.rowCount) return;
      if (cur.version !== v.version || cur.fence !== v.fence || !allowed(cur))
        return this.finish(c, cur, turn);
      if (d.consent && cur.turns > turn.ordinal)
        return this.finish(c, cur, turn);
      await recordTimelineEvent(
        c,
        v.tenant,
        v.shipment,
        "agent",
        called ? "EXTRACT_MODEL" : "EXTRACT_LOCAL",
        turn.id,
      );
      cur.language = x.language;
      cur.state = d.state;
      cur.context = this.vault.seal(id, d.memory);
      await this.exec.persist(c, cur, turn.id, d);
      if (d.consent) {
        cur.version++;
        await c.query(
          `update "ConversationTurn" set status='WAITING_EXECUTION',lease=null,outcome=$3 where tenant=$1 and id=$2`,
          [v.tenant, turn.id, d.reason],
        );
        await save(c, cur);
      } else {
        if (cur.state === "HUMAN_REVIEW") await escalate(c, cur, d.reason);
        await this.finish(c, cur, turn, d.reply, d.reason);
      }
    });
    return true;
  }
  async send(id: string, text: string, source: string = uuid()) {
    const tid = await this.accept(id, text, this.vault.digest(source));
    const join = async () => {
      const end = Date.now() + (this.options.timeoutMs ?? 60000);
      while (Date.now() < end) {
        const result = await this.p.db.tx(async (c) => {
          const v = await session(c, this.p.tenant, id);
          const row = (
            await c.query<Turn>(
              'select status,outbound,outcome from "ConversationTurn" where tenant=$1 and id=$2',
              [v.tenant, tid],
            )
          ).rows[0];
          if (row.status === "COMPLETED")
            return {
              messages:
                v.suppressed && !stop(text)
                  ? []
                  : await this.reply(c, v, row.outbound),
            };
        });
        if (result) return result;
        if (this.options.waitForWorker || !(await this.pump(id)))
          await sleep(35);
      }
      throw Error("TIMEOUT");
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        join(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(Error("TIMEOUT")),
            this.options.timeoutMs ?? 60000,
          );
        }),
      ]);
    } catch (e) {
      if (!stop(text)) throw e;
      return this.p.db.tx(async (c) => {
        const v = await session(c, this.p.tenant, id);
        const row = (
          await c.query(
            `select outbound from "ConversationTurn" where tenant=$1 and id=$2 and outcome='STOP'`,
            [v.tenant, tid],
          )
        ).rows[0];
        if (!row?.outbound) throw e;
        return { messages: await this.reply(c, v, row.outbound) };
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
