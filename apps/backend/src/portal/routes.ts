import type { Hono, Context } from "hono";
import { investigation } from "./investigation";
import { operations, perform } from "./commands";
import { listing } from "./cases";
import { stream, watermark } from "./events";
import {
  availableSlots,
  filters,
  command,
  thread,
  type Identity,
} from "contracts";
import { z } from "zod";
import { dates, say } from "rescue-agent";
import type { Channels } from "../channels";
import { exchange, authenticate, origin, invite } from "./session";

export function redact(text: string) {
  // Display only fixed vocabulary in the masked transcript. Never forward unrecognized tokens.
  if (/address|landmark|pincode|\d{6}|@|\+\d|पता|முகவரி/i.test(text))
    return "[Private details]";
  const safe =
    /^(?:tomorrow|today|morning|afternoon|evening|delivery|attempt|scheduled|for|yes|no|please|confirm|stop|return|it|help|kal|aaj|shaam|subah|haan|nahi|hi|hello|thank|you|thanks|morning|send|my|order|reschedule|delivery|की|कल|सुबह|शाम|हाँ|நாளை|காலை|ஆம்|\d{4}-\d\d-\d\d)$/iu;
  return text
    .split(/\s+/)
    .map((w) => (safe.test(w) ? w : "•••"))
    .join(" ")
    .replace(/•••( •••)+/g, "•••");
}
export function portal(api: Hono, channels: Channels, demo = false) {
  const chat = channels.web,
    { db, tenant: t } = chat.p;
  const base = "/api/portal";
  const body = async (c: Context) => c.req.json().catch(() => null);
  const denied = (c: Context) => c.json({ error: "ACCESS" }, 401);
  api.use(base + "/*", async (c, next) => {
    c.header("Referrer-Policy", "no-referrer");
    if (
      c.req.method !== "GET" &&
      (c.req.header("Origin") !== origin() || c.req.header("X-Rescue") !== "1")
    )
      return c.json({ error: "ORIGIN" }, 403);
    try {
      await next();
    } catch {
      return c.json({ error: "UNAVAILABLE" }, 503);
    }
  });
  let exchanges: number[] = [];
  api.post(base + "/exchange", async (c) => {
    exchanges = exchanges.filter((t) => t > Date.now() - 60000);
    if (exchanges.length >= 120) return c.json({ error: "RATE" }, 429);
    exchanges.push(Date.now());
    const input = z
      .strictObject({
        token: z.string().regex(/^[a-f0-9]{64}$/),
        conversation: z.uuid().nullable(),
      })
      .safeParse(await body(c));
    if (!input.success) return denied(c);
    return exchange(c, db, t, input.data.token, input.data.conversation);
  });
  async function history(c: Context, who: Identity, id: string) {
    if (!z.uuid().safeParse(id).success)
      return c.json({ error: "MISSING" }, 404);
    const before = z.coerce
      .number()
      .int()
      .positive()
      .max(2147483647)
      .default(2147483647)
      .safeParse(c.req.query("before"));
    if (!before.success) return c.json({ error: "INVALID" }, 400);
    return db.tx(async (tx) => {
      await tx.query("set transaction isolation level repeatable read");
      const v = (
        await tx.query(
          `select v.*,r.id as case_id,r.status as case_status,e.category,
 exists(select 1 from "ConversationTurn" x where x.tenant=v.tenant and x.conversation=v.id and x.status<>'COMPLETED') busy,
 exists(select 1 from "ConversationTurn" x where x.tenant=v.tenant and x.conversation=v.id and x.status='PROCESSING' and x.lease>now()) processing,
 (select p.status from "ResolutionPlan" p where p.tenant=v.tenant and p.conversation=v.id order by p.revision desc limit 1) verification
 from "Conversation" v join "RescueCase" r on (v.tenant,v.rescue)=(r.tenant,r.id)
 join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event)
 where v.tenant=$1 and v.channel='web' and case when $3 then v.id=$2 else r.id=$2 end`,
          [t, id, !!who.conversation],
        )
      ).rows[0];
      const detail = who.conversation
        ? undefined
        : await investigation(tx, t, id, who, chat.vault);
      if (!v && detail)
        return c.json({
          ...detail,
          demo,
          identity: who,
          messages: [],
          state: detail.row.status,
          cursor: await watermark(tx, t, null),
        });
      if (!v) return c.json({ error: "MISSING" }, 404);
      const rows = (
        await tx.query(
          `select * from "Message" where tenant=$1 and conversation=$2 and sequence<$3 and delivery='VISIBLE' order by sequence desc limit 51`,
          [t, v.id, before.data],
        )
      ).rows;
      const messages = rows
        .slice(0, 50)
        .reverse()
        .map((m) => {
          const text = chat.vault.open<string>(m.id, m.encrypted);
          const safeTemplate =
            m.direction === "AGENT" &&
            (m.sequence === 1 ||
              ["REMINDER", "STOP", "VERIFIED"].includes(m.redacted)) &&
            !/\d{6}|@/.test(text);
          return {
            id: m.id,
            clientId: m.clientId,
            sender: m.direction,
            at: m.created.toISOString(),
            sequence: m.sequence,
            text: who.conversation || safeTemplate ? text : redact(text),
          };
        });
      if (
        v.case_status === "CLOSED" &&
        !["RESOLVED", "OPTED_OUT"].includes(v.state)
      )
        v.state = "CLOSED";
      const ready =
        v.owner === "BOT" &&
        !v.busy &&
        !["CLOSED", "OPTED_OUT", "RESOLVED"].includes(v.state);
      const confirming = v.state === "AWAITING_CONFIRMATION";
      const choices = ready
        ? confirming
          ? [
              { label: say(v.language, "confirm"), text: "yes" },
              {
                label:
                  (
                    {
                      hi: "बदलें",
                      ta: "மாற்றவும்",
                      hinglish: "Badlein",
                    } as Record<string, string>
                  )[v.language] ?? "Change details",
                text: "no",
              },
            ]
          : [
              ...(v.category === "COD_NOT_READY" && chat.options.policy?.prepaid
                ? [{ label: say(v.language, "payment-mode"), text: "prepaid" }]
                : []),
            ]
        : [];
      const now = chat.p.client.now(),
        calendar = dates(now);
      const data = thread.parse({
        slots: Object.fromEntries(
          calendar.map((date) => [date, availableSlots(date, now)]),
        ),
        messages,
        state: v.state,
        owner: v.owner,
        language: v.language,
        version: v.version,
        revision: v.revision,
        busy: v.busy,
        processing: v.processing,
        hasMore: rows.length > 50,
        choices,
        dates: ready && !confirming ? calendar : [],
        prepaid: chat.options.policy?.prepaid ?? false,
        verification: v.verification ?? "NONE",
        cursor: await watermark(tx, t, who.conversation),
      });
      return c.json({
        ...data,
        identity: who,
        ...detail,
        demo: !!detail && demo,
        available: detail ? calendar : undefined,
      });
    });
  }
  api.get(base + "/chat/:id", async (c) => {
    const id = c.req.param("id")!,
      who = await authenticate(c, db, t, id);
    return who ? history(c, who, id) : denied(c);
  });
  api.post(base + "/chat/:id/messages", async (c) => {
    const id = c.req.param("id")!,
      who = await authenticate(c, db, t, id);
    if (!who) return denied(c);
    const input = command.safeParse(await body(c));
    if (!input.success) return c.json({ error: "INVALID" }, 400);
    const data = input.data;
    try {
      const turn = await chat.accept(
        id,
        data.text,
        chat.vault.digest("portal:" + data.clientMessageId),
        data,
      );
      return c.json(
        { accepted: true, turn, clientMessageId: data.clientMessageId },
        202,
      );
    } catch (e) {
      if (
        e instanceof Error &&
        ["INELIGIBLE", "STALE", "AMBIGUOUS"].includes(e.message)
      )
        return c.json({ error: "CONFLICT" }, 409);
      throw e;
    }
  });
  api.get(base + "/chat/:id/events", (c) =>
    stream(c, db, t, c.req.param("id")!),
  );
  api.get(base + "/ops/events", (c) => stream(c, db, t, null));
  for (const endpoint of ["/ops/cases", "/ops/metrics"])
    api.post(base + endpoint, async (c) => {
      const who = await authenticate(c, db, t, null);
      if (!who) return denied(c);
      const f = filters.safeParse(await body(c));
      if (!f.success) return c.json({ error: "INVALID" }, 400);
      return db.tx(async (tx) => {
        await tx.query("set transaction isolation level repeatable read");
        const result = await listing(tx, t, f.data, who);
        return c.json(
          endpoint === "/ops/metrics"
            ? {
                metrics: result.metrics,
                cursor: result.cursor,
                filters: { ...f.data, search: undefined },
              }
            : result,
        );
      });
    });
  api.post(base + "/ops/cases/:id/simulator", async (c) => {
    if (!demo) return c.json({ error: "DISABLED" }, 404);
    const who = await authenticate(c, db, t, null);
    if (!who) return denied(c);
    if (
      who.role === "viewer" ||
      !["operational", "demo", "SANDBOX_SHOWCASE", "FIXTURE_SHOWCASE"].includes(
        who.environment,
      )
    )
      return c.json({ error: "DENIED" }, 403);
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success)
      return c.json({ error: "INVALID" }, 400);
    const row = (
      await db.query(
        `select s.awb,e.source,v.id from "RescueCase" r
     join "Shipment" s on (s.tenant,s.id)=(r.tenant,r.shipment)
     join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event)
     left join "Conversation" v on (v.tenant,v.rescue)=(r.tenant,r.id)
     where r.tenant=$1 and r.id=$2 and e.status='open' and r.status in ('QUEUED','READY_FOR_CONVERSATION')
     and (v.id is null or (v.channel='web' and v.expires>now() and v.closed is null))
     and not exists(select 1 from "CustomerOptOut" where tenant=$1 and shipment=s.id)`,
        [t, id],
      )
    ).rows[0];
    if (!row) return c.json({ error: "INELIGIBLE" }, 409);
    try {
      const conversation =
        row.id ??
        (await chat.start(row.awb, "web", undefined, row.source))
          .conversation_id;
      const url = await invite(db, t, who.actor, "customer", conversation, 2);
      return c.json({ path: url.slice(origin().length) });
    } catch {
      return c.json({ error: "UNAVAILABLE" }, 409);
    }
  });
  api.post(base + "/ops/cases/:id/:op", async (c) => {
    const who = await authenticate(c, db, t, null);
    if (!who) return denied(c);
    const op = c.req.param("op");
    if (
      who.role === "viewer" ||
      (op === "transfer" && who.role !== "supervisor")
    )
      return c.json({ error: "DENIED" }, 403);
    const x = operations.safeParse({ ...((await body(c)) as object), op });
    if (!x.success) return c.json({ error: "INVALID" }, 400);
    const id = c.req.param("id")!;
    try {
      return c.json(await perform(chat, who, id, x.data));
    } catch (e) {
      if (e instanceof Error && e.message === "MISSING")
        return c.json({ error: "MISSING" }, 404);
      if (e instanceof Error && ["INVALID", "INVALID_DATE"].includes(e.message))
        return c.json({ error: "INVALID" }, 400);
      if (e instanceof Error && ["STALE", "INELIGIBLE"].includes(e.message)) {
        const current = (
          await db.query(
            "select owner,assignee,fence from \"Conversation\" where tenant=$1 and rescue=$2 and channel='web'",
            [t, id],
          )
        ).rows[0];
        return c.json({ error: "CONFLICT", current }, 409);
      }
      throw e;
    }
  });
  api.get(base + "/ops/cases/:id", async (c) => {
    const who = await authenticate(c, db, t, null);
    return who ? history(c, who, c.req.param("id")!) : denied(c);
  });
}
