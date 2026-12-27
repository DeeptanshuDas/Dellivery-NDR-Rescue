// Explicit opt-in. Never accepts an existing AWB, tenant or key.
import { db, tenant } from "../tests/db";
import { limiter, uuid } from "../packages/database/src";
import { Client, TmsError } from "../packages/tms-client/src";
import { dates } from "../packages/agent/src";
import { Pipeline } from "../apps/backend/src/ingestion";
import { Channels } from "../apps/backend/src/channels";
import { app } from "../apps/backend/src/app";
import { z } from "zod";
if (
  process.env.ENABLE_LIVE_SANDBOX_TESTS !== "true" ||
  process.argv[2] !== "--fresh-synthetic-only"
)
  throw Error("DISABLED");
const master = uuid(),
  permit = limiter(db);
let key = "",
  dropped = false;
let budget = 60;
const deadline = Date.now() + 300000;
const limitedFetch = (url: URL, init: RequestInit) => {
  if (--budget < 0 || Date.now() >= deadline) throw Error("BUDGET");
  return fetch(url, init);
};
const client = new Client({
  secret: () => key,
  master,
  permit,
  fetch: limitedFetch,
});
const messages = z.array(z.strictObject({ text: z.string().min(1) })).length(1);
const service = new Pipeline(db, await tenant(), client, master);
const channels = new Channels(
  db,
  master,
  true,
  service,
  { policy: { prepaid: true } },
  {
    fetch: async (u, i) => {
      const response = await limitedFetch(u, i);
      if (!dropped && u.pathname.endsWith("/reattempt") && response.ok) {
        dropped = true;
        await response.body?.cancel();
        throw Error("SIMULATED_ACK_LOSS");
      }
      return response;
    },
  },
);
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 150,
  fetch: app(async () => {}, {
    p: service,
    channels,
    ops: uuid(),
    hook: uuid(),
  }).fetch,
});
async function post(body: object, path = "") {
  const response = await fetch(
    new URL("/api/eval/conversations" + path, server.url),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (response.status !== 200) throw Error("HTTP_" + response.status);
  return response.json();
}
const date = dates(Date.now()).at(-1)!;
try {
  const issued = await client.sandboxTenant(
    "Synthetic conversation acceptance",
    true,
  );
  key = z.string().min(8).parse(issued.api_key);
  const created = new Set<string>();
  for (const [reason, text, expected] of [
    ["FUTURE_DELIVERY_REQUESTED", date + " evening", "REATTEMPT_SCHEDULED"],
    [
      "ADDRESS_ISSUE",
      "Address: 42 Synthetic Test Street, landmark Test Tower, Delhi, 110016",
      "ADDRESS_UPDATED",
    ],
    ["COD_NOT_READY", "Switch to prepaid", "PAYMENT_LINK_SENT"],
    ["CUSTOMER_REFUSED", "Return this order", "RTO_CONFIRMED"],
    ["CUSTOMER_NOT_REACHABLE", "STOP", "CUSTOMER_OPTED_OUT"],
  ]) {
    try {
      const f = await client.sandboxNdr(
        {
          customer_name: "Synthetic Test",
          reason_code: reason,
          language: "en",
        },
        true,
      );
      if (created.has(f.awb)) throw Error("DUPLICATE");
      created.add(f.awb);
      const before = await client.getShipment(f.awb);
      if (
        before.status !== "NDR" ||
        before.opted_out ||
        before.timeline.length !== 1
      )
        throw Error("NOT_FRESH");
      const start = z
        .strictObject({ conversation_id: z.uuid(), messages })
        .parse(await post({ awb: f.awb, tms_api_key: key }));
      const send = async (text: string) =>
        z
          .strictObject({ messages })
          .parse(
            await post({ text }, "/" + start.conversation_id + "/messages"),
          ).messages[0].text;
      const first = await send(text);
      if (text !== "STOP" && !first.includes("confirm"))
        throw Error("NO_OFFER");
      const last = text === "STOP" ? first : await send("yes");
      const after = await client.getShipment(f.awb);
      const fresh = after.timeline.filter(
        (e) =>
          "event" in e &&
          e.event === expected &&
          !before.timeline.some((b) => b.id === e.id),
      );
      const checked =
        expected === "REATTEMPT_SCHEDULED"
          ? dropped &&
            after.next_attempt?.date === date &&
            after.next_attempt.slot === "evening" &&
            last.includes("scheduled") &&
            last.includes(date)
          : expected === "ADDRESS_UPDATED"
            ? after.address?.line1 === "42 Synthetic Test Street" &&
              after.address.landmark === "Test Tower" &&
              after.address.city === "Delhi" &&
              after.address.pincode === "110016" &&
              last.includes("Address updated")
            : expected === "PAYMENT_LINK_SENT"
              ? after.payment_mode === "PREPAID_PENDING" &&
                last.includes("Payment is unconfirmed")
              : expected === "RTO_CONFIRMED"
                ? after.status === "RTO_CONFIRMED" &&
                  last.includes("Return to sender")
                : after.opted_out && last.includes("stopped");
      const evidence = await db.query(
        `select a.status from "ActionExecution" a join "ResolutionStep" s on s.execution=a.id join "ResolutionPlan" p on p.id=s.plan where p.conversation=$1 and a.status='VERIFIED' and a.evidence is not null`,
        [start.conversation_id],
      );
      console.log(expected, {
        newEvents: fresh.length,
        matched: !!checked,
        verified: evidence.rowCount,
      });
      if (fresh.length !== 1 || !checked || evidence.rowCount !== 1)
        process.exitCode = 1;
    } catch (e) {
      console.log(
        expected,
        e instanceof TmsError
          ? e.category
          : e instanceof Error &&
              /^(HTTP_\d+|NO_OFFER|DUPLICATE|NOT_FRESH)$/.test(e.message)
            ? e.message
            : "FAILED",
      );
      process.exitCode = 1;
    }
  }
} catch (e) {
  console.log(
    "fixture setup failed",
    e instanceof TmsError ? e.category : "unknown",
  );
  process.exitCode = 1;
} finally {
  await server.stop(true);
  await db.end();
}
