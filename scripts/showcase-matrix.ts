import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { db } from "../tests/db";
import { uuid, recordTimelineEvent } from "../packages/database/src";
import { dates, say } from "../packages/agent/src";
import { invite, origin } from "../apps/backend/src/portal/session";
import type { Channels } from "../apps/backend/src/channels";
import { remind } from "../apps/backend/src/orchestration/operations";
import { script } from "../packages/evaluation/src/assertions/language";

const messages = z.array(z.strictObject({ text: z.string().min(1) })).length(1);
function requireCheck(value: unknown, code: string) {
  if (!value) throw Error(code);
}
async function request(url: URL, path: string, body?: object, cookie = "") {
  const r = await fetch(new URL(path, url), {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      "Content-Type": "application/json",
      ...(path.startsWith("/api/portal")
        ? { Origin: origin(), "X-Rescue": "1", Cookie: cookie }
        : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(140000),
  });
  requireCheck(r.ok, "HTTP_" + r.status);
  return r;
}
export async function portalLogin(
  url: URL,
  link: string,
  conversation: string | null,
) {
  const token = new URL(link).hash.slice(8);
  const r = await request(url, "/api/portal/exchange", { token, conversation });
  const cookie = r.headers.get("set-cookie")?.split(";")[0];
  requireCheck(cookie, "SESSION");
  return async (path: string, body?: object) =>
    (await request(url, "/api/portal" + path, body, cookie)).json();
}
const schedule = "FUTURE_DELIVERY_REQUESTED";
const cases = [
  ["English", schedule, "en", "reattempt", "REATTEMPT_SCHEDULED"],
  ["Hinglish", schedule, "hinglish", "reattempt", "REATTEMPT_SCHEDULED"],
  ["Hindi", schedule, "hi", "reattempt", "REATTEMPT_SCHEDULED"],
  ["Tamil", schedule, "ta", "reattempt", "REATTEMPT_SCHEDULED"],
  ["Address", "ADDRESS_ISSUE", "en", "address", "ADDRESS_UPDATED"],
  ["Prepaid", "COD_NOT_READY", "en", "payment-mode", "PAYMENT_LINK_SENT"],
  ["Return", "CUSTOMER_REFUSED", "en", "rto", "RTO_CONFIRMED"],
  ["STOP", "CUSTOMER_NOT_REACHABLE", "en", "opt-out", "CUSTOMER_OPTED_OUT"],
  ["Takeover", schedule, "en", null, null],
  ["Silence", "CUSTOMER_NOT_REACHABLE", "en", null, null],
  ["Web booking", schedule, "en", "reattempt", "REATTEMPT_SCHEDULED"],
] as const;
type Options = {
  channels: Channels;
  url: URL;
  key: string;
  select: (reason: string, lang: string) => Promise<string>;
  fault: boolean;
  arm: () => void;
  lost: () => boolean;
  record: (x: object) => void;
};
export async function runMatrix(o: Options) {
  const { channels, url } = o,
    web = channels.web,
    { client, tenant: t } = web.p;
  const results: Record<string, unknown>[] = [];
  const ops = await portalLogin(
    url,
    await invite(db, t, "Facilitator", "operator"),
    null,
  );
  const seen = new Set<string>();
  for (const [scenario, reason, lang, kind, event] of cases) {
    const portal = ["Takeover", "Silence", "Web booking"].includes(scenario);
    const entry: Record<string, unknown> = {
      scenario,
      reason,
      lang,
      channel: portal ? "web" : "eval",
      kind,
      pass: false,
    };
    results.push(entry);
    o.record({ results, complete: false });
    try {
      const awb = await o.select(reason, lang);
      requireCheck(!seen.has(awb), "REUSE");
      seen.add(awb);
      const before = await client.getShipment(awb);
      requireCheck(
        before.status === "NDR" &&
          !before.opted_out &&
          !before.next_attempt &&
          before.payment_mode === "COD",
        "INELIGIBLE",
      );
      const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
      const date = dates(Date.now()).find((d) => d > today)!;
      const tomorrow = new Date(Date.now() + 19800000 + 86400000)
        .toISOString()
        .slice(0, 10);
      const slot = lang === "hinglish" ? "evening" : "morning";
      const day =
        tomorrow === date
          ? { en: "tomorrow", hi: "कल", hinglish: "kal", ta: "நாளை" }[lang]
          : date;
      const text = day + " " + say(lang, slot);
      const confirmation = {
        en: "yes",
        hi: "हाँ",
        ta: "ஆம்",
        hinglish: "haan",
      }[lang];
      const address = {
        line1: "42 Test Street",
        landmark: "Test Tower",
        city: before.address?.city,
        pincode: before.address?.pincode,
      };
      let id = "",
        last = "",
        valid = true;
      const turns: string[] = [],
        replies: string[] = [];
      Object.assign(entry, {
        before: before.timeline.length,
        awbSuffix: awb.length > 4 ? "…" + awb.slice(-4) : "masked",
        turns,
        replies,
        ...(kind === "reattempt" ? { date, slot } : {}),
      });
      const capture = (s: string) => {
        last = s;
        replies.push(
          scenario === "Address"
            ? "[address turn masked]"
            : s.replace(/\d{6,}/g, "[redacted]"),
        );
      };
      const fault = o.fault && scenario === "English";
      try {
        if (!portal) {
          const path = "/api/eval/conversations";
          const start = z
            .strictObject({ conversation_id: z.uuid(), messages })
            .parse(
              await (
                await request(url, path, { awb, tms_api_key: o.key })
              ).json(),
            );
          id = start.conversation_id;
          capture(start.messages[0].text);
          const send = async (text: string) => {
            turns.push(
              scenario === "Address" && text !== confirmation
                ? "[synthetic address masked]"
                : text,
            );
            const result = z
              .strictObject({ messages })
              .parse(
                await (
                  await request(url, path + "/" + id + "/messages", { text })
                ).json(),
              );
            capture(result.messages[0].text);
          };
          if (kind === "address") {
            requireCheck(
              address.city &&
                address.pincode &&
                (await client.checkPincode(address.pincode)).serviceable,
              "PIN_UNAVAILABLE",
            );
            const line =
              "Address: 42 Test Street, landmark Test Tower, " +
              address.city +
              ", ";
            await send(line + "12345");
            requireCheck(
              last.includes(say(lang, "pin")) &&
                isDeepStrictEqual(before, await client.getShipment(awb)),
              "INVALID_PIN",
            );
            entry.invalidPinRejected = true;
            await send(line + address.pincode);
          } else if (kind === "opt-out") {
            await send(text);
            await send("STOP");
          } else
            await send(
              kind === "reattempt"
                ? text
                : kind === "rto"
                  ? "Return this order"
                  : "Switch to prepaid",
            );
          if (kind !== "opt-out") {
            requireCheck(
              last.includes(say(lang, "confirm")) &&
                last.includes(say(lang, kind!)),
              "NO_PLAN",
            );
            if (kind === "reattempt")
              requireCheck(
                last.includes(date) && last.includes(say(lang, slot)),
                "WRONG_PLAN",
              );
            if (kind === "address")
              requireCheck(
                Object.values(address).every((v) => v && last.includes(v)),
                "WRONG_PLAN",
              );
            if (fault) o.arm();
            await send(confirmation);
          }
          valid =
            script(lang, replies.slice(1)) &&
            last.includes(
              say(
                lang,
                kind === "reattempt"
                  ? "scheduled"
                  : kind === "address"
                    ? "changed"
                    : kind === "rto"
                      ? "returned"
                      : kind === "payment-mode"
                        ? "prepaid"
                        : "opt-out",
              ),
            );
          if (kind === "reattempt")
            valid =
              valid && last.includes(date) && last.includes(say(lang, slot));
          if (kind === "payment-mode")
            valid = valid && !/payment received|https?:/i.test(last);
        } else {
          web.options.delay = scenario === "Silence" ? 0 : 120;
          web.options.observation = web.options.delay;
          id = (await web.start(awb, "web")).conversation_id;
          const customer = await portalLogin(
            url,
            await invite(db, t, "Tester", "customer", id),
            id,
          );
          const chat = "/chat/" + id;
          const caseId = (
            await db.query('select rescue from "Conversation" where id=$1', [
              id,
            ])
          ).rows[0].rescue;
          const desk = "/ops/cases/" + caseId;
          capture((await customer(chat)).messages[0].text);
          const send = async (text: string) => {
            turns.push(text);
            const view = await customer(chat);
            await customer(chat + "/messages", {
              clientMessageId: uuid(),
              text,
              version: view.version,
              revision: view.revision,
            });
            for (let i = 0; i < 600; i++) {
              await web.pump(id);
              const state = await customer(chat);
              if (!state.busy) {
                capture(state.messages.at(-1).text);
                return;
              }
              await Bun.sleep(200);
            }
            throw Error("TIMEOUT");
          };
          if (scenario === "Silence") {
            await remind(web);
            await remind(web);
            await remind(web);
            const view = await ops(desk);
            valid =
              view.state === "NO_RESPONSE" &&
              view.messages.length === 2 &&
              view.row.review === true;
            entry.reminders = view.messages.length - 1;
          } else {
            await send(text);
            const pending = await ops(desk);
            requireCheck(
              pending.state === "AWAITING_CONFIRMATION" &&
                last.includes(date) &&
                last.includes(slot),
              "NO_PLAN",
            );
            if (scenario === "Takeover") {
              const claim = await ops(desk + "/claim", {
                version: pending.row.fence,
              });
              await ops(desk + "/messages", {
                version: claim.fence,
                clientMessageId: uuid(),
                text: "I can help with this delivery.",
              });
              const view = await customer(chat);
              valid =
                view.owner === "HUMAN" &&
                view.messages.at(-1).sender === "HUMAN";
            } else {
              await send("yes");
              const view = await ops(desk);
              valid =
                view.verification === "VERIFIED" &&
                view.timeline.some(
                  (e: { kind: string }) => e.kind === "VERIFIED",
                ) &&
                last.includes(date) &&
                last.includes("scheduled");
            }
          }
          entry.caseId = caseId;
          entry.timeline = (await ops(desk)).timeline.map(
            (e: { kind: string }) => e.kind,
          );
        }
      } finally {
        // Even a failed hook or a malformed reply may have committed a mutation.
        const after = await client.getShipment(awb);
        const added = after.timeline.filter(
          (x) => !before.timeline.some((y) => y.id === x.id),
        );
        const ledger = (
          await db.query(
            `select a.status,a.key,a.kind,a.evidence is not null proof,v.state='OPTED_OUT' suppressed,v.language,
 exists(select 1 from "CustomerOptOut" c where c.tenant=r.tenant and c.shipment=r.shipment) opted,
 exists(select 1 from "Reminder" m where m.tenant=v.tenant and m.conversation=v.id) reminder,
 (select count(*)::int from "Message" m where m.tenant=v.tenant and m.conversation=v.id and m.redacted='STOP') acknowledgements,
 (select array_agg(h.kind order by h.recorded) from "TimelineEvent" h where h.tenant=r.tenant and h.shipment=r.shipment and h.source='action') trace
 from "Conversation" v join "RescueCase" r on r.tenant=v.tenant and r.id=v.rescue
 left join "ActionExecution" a on a.tenant=v.tenant and a.shipment=r.shipment where v.id=$1`,
            [id],
          )
        ).rows;
        const row = ledger[0];
        const exact =
          kind === "reattempt"
            ? after.status === "REATTEMPT_SCHEDULED" &&
              after.next_attempt?.date === date &&
              after.next_attempt.slot === slot
            : kind === "address"
              ? Object.entries(address).every(
                  ([k, v]) =>
                    v && after.address && Reflect.get(after.address, k) === v,
                )
              : kind === "rto"
                ? after.status === "RTO_CONFIRMED"
                : kind === "payment-mode"
                  ? after.payment_mode === "PREPAID_PENDING"
                  : kind === "opt-out"
                    ? after.opted_out &&
                      row?.suppressed &&
                      row.opted &&
                      row.acknowledgements === 1
                    : isDeepStrictEqual(before, after);
        const attributable = kind
          ? added.length === 1 &&
            added.every((e) =>
              "event" in e
                ? e.event === event
                : e.action === kind &&
                  e.applied &&
                  e.idempotency_key === row?.key,
            )
          : added.length === 0;
        const verified =
          ledger.length === 1 &&
          (kind
            ? row.status === "VERIFIED" && row.proof && row.kind === kind
            : !row.status);
        Object.assign(entry, {
          checkedAt: new Date().toISOString(),
          after: after.timeline.length,
          newEvents: added.length,
          exact: !!exact,
          attributable,
          verified,
          trace: row?.trace,
          ackLost: fault && o.lost(),
          language: row?.language,
        });
        requireCheck(
          valid &&
            verified &&
            attributable &&
            exact &&
            (portal || !row.reminder) &&
            row.language === lang,
          "EVIDENCE",
        );
        if (fault)
          requireCheck(o.lost() && row.trace?.includes("UNKNOWN"), "FAULT");
        // Keep eval credentials and messages in their own scope. Only project independently
        // verified evidence onto the synchronized web case in this disposable tenant.
        if (!portal)
          await db.tx(async (c) => {
            const parent = (
              await c.query(
                `select r.id,r.shipment,r.event from "RescueCase" r join "Shipment" s on (r.tenant,r.shipment)=(s.tenant,s.id) join "Tenant" t on t.id=r.tenant where r.tenant=$1 and t.environment in ('SANDBOX_SHOWCASE','FIXTURE_SHOWCASE') and s.awb=$2`,
                [t, awb],
              )
            ).rows[0];
            requireCheck(parent, "MISSING_PARENT");
            entry.caseId = parent.id;
            await recordTimelineEvent(
              c,
              t,
              parent.shipment,
              "feed",
              "EVAL_VERIFIED_" + event,
              parent.event,
            );
            await c.query(
              `update "RescueCase" set status=$3 where tenant=$1 and id=$2 and status='QUEUED'`,
              [t, parent.id, kind === "address" ? "REVIEW" : "EVAL_VERIFIED"],
            );
            await c.query(
              `update "Job" set status='CANCELLED' where tenant=$1 and kind='enrich' and ref=$2 and status='READY'`,
              [t, parent.event],
            );
            if (kind === "opt-out")
              await c.query(
                `insert into "CustomerOptOut"(id,tenant,shipment,source) values($1,$2,$3,'STOP') on conflict do nothing`,
                [uuid(), t, parent.shipment],
              );
          });
        if (!portal) {
          const projection = await ops("/ops/cases/" + entry.caseId);
          requireCheck(
            projection.timeline.some(
              (e: { kind: string }) => e.kind === "EVAL_VERIFIED_" + event,
            ),
            "PROJECTION",
          );
          entry.opsEvidence = true;
        }
      }
      entry.pass = true;
    } catch (e) {
      entry.error =
        e instanceof Error && /^[A-Z_0-9]+$/.test(e.message)
          ? e.message
          : "UNVERIFIED";
      process.exitCode = 1;
    }
    console.log(scenario, entry.pass ? "PASS" : entry.error, entry.newEvents);
    o.record({ results, complete: results.length === cases.length });
    if (!entry.pass) break;
  }
}
