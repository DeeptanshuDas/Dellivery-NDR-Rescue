import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import { Fake } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
import { listing } from "../../apps/backend/src/portal/cases";
import { observe } from "../../apps/backend/src/ingestion/outcomes";
import { shipment, type Filters } from "../../packages/contracts/src";

const report = (t: string, f: Partial<Filters> = {}) =>
  db.tx((c) =>
    listing(
      c,
      t,
      { page: 1, ...f },
      {
        role: "viewer",
        actor: "Test",
        tenant: t,
        environment: "demo",
        conversation: null,
      },
    ),
  );
async function open(
  t: string,
  awb: string,
  source = awb,
  at = "2024-05-03T18:30:00Z",
  minutes = 0,
) {
  const f = new Fake();
  f.items = [
    {
      awb,
      ndr_id: source,
      reason_code: "FUTURE_DELIVERY_REQUESTED",
      attempted_at: at,
    },
  ];
  const chat = new Conversations(
    new Pipeline(db, t, f.client(), "test"),
    "test",
  );
  const id = (await chat.start(awb, "web")).conversation_id;
  if (minutes) {
    await chat.send(
      id,
      awb === "C" ? "I don't want it at all, return it" : "tomorrow morning",
    );
    await chat.send(id, "yes");
    expect(f.timeline).toHaveLength(1);
    await db.query(
      `update "ActionExecution" set verified='2024-05-04T00:00Z'::timestamptz+$3*interval '1 minute' where tenant=$1 and shipment=(select id from "Shipment" where tenant=$1 and awb=$2)`,
      [t, awb, minutes],
    );
  }
  await db.query(
    `update "Message" set created='2024-05-04T00:00Z' where tenant=$1 and conversation=$2 and sequence=1`,
    [t, id],
  );
  return id;
}
async function event(
  t: string,
  awb: string,
  kind: string,
  at = "2024-05-05T00:00:00Z",
) {
  const s = (
    await db.query('select id from "Shipment" where tenant=$1 and awb=$2', [
      t,
      awb,
    ])
  ).rows[0];
  await db.tx((c) =>
    observe(
      c,
      t,
      s.id,
      shipment.parse({
        awb,
        status: kind,
        timeline: [{ at, event: kind, detail: "" }],
      }),
    ),
  );
}
test("five contacted cases, four shipments, duplicate verification and exact counts", async () => {
  const t = await tenant();
  const old = await open(t, "A", "old", "2024-05-02T00:00:00Z");
  await db.query(
    `update "RescueCase" set status='CLOSED' where tenant=$1 and id=(select rescue from "Conversation" where id=$2)`,
    [t, old],
  );
  for (const [awb, d] of [
    ["A", 5],
    ["B", 10],
    ["C", 45],
    ["D", 0],
  ] as const)
    await open(t, awb, awb, undefined, d);
  const missing = (await report(t)).metrics;
  expect(missing).toMatchObject({
    deliveryAvailable: false,
    rescueRate: null,
    unknown: 4,
    scheduled: 2,
  });
  await event(t, "A", "DELIVERED");
  await event(t, "C", "RETURNED");
  const initial = (await report(t)).metrics;
  expect(initial).toMatchObject({
    eligible: 5,
    contacted: 5,
    resolved: 3,
    confirmedReturns: 1,
    median: 10,
    p90: 38,
    timed: 3,
    matured: 4,
    rescued: 1,
    returned: 1,
    rescueRate: 25,
    returnRate: 25,
    completed: 1,
    successRate: 100,
    unknown: 2,
  });
  await db
    .query(
      `insert into "TimelineEvent"(id,tenant,shipment,source,kind,ref,dedupe,occurred,recorded)
 select gen_random_uuid(),tenant,shipment,source,kind,ref,gen_random_uuid(),occurred,now() from "TimelineEvent" where tenant=$1 and kind='VERIFIED' and shipment=(select id from "Shipment" where tenant=$1 and awb='A')`,
      [t],
    )
    .then((r) => expect(r.rowCount).toBeGreaterThan(0));
  await event(t, "A", "DELIVERED");
  expect({ ...(await report(t)).metrics, asOf: initial.asOf }).toEqual(initial);
  expect((await report(t, { metric: "rescued" })).total).toBe(2);
  expect((await report(t, { metric: "resolved" })).total).toBe(3);
}, 30000);
test("empty, delayed delivery, IST boundaries, identical AWB across tenants and measured zero", async () => {
  const a = await tenant(),
    b = await tenant();
  expect((await report(a)).metrics).toMatchObject({
    coverage: null,
    rescueRate: null,
    returnRate: null,
    median: null,
    successRate: null,
  });
  await open(a, "S", "S", undefined, 10);
  await open(b, "S");
  await event(b, "S", "DELIVERED");
  expect((await report(a)).metrics.deliveryAvailable).toBe(false);
  expect((await report(b)).metrics.rescueRate).toBe(0);
  expect((await report(a, { to: "2024-05-03" })).total).toBe(0);
  expect(
    (await report(a, { from: "2024-05-04", to: "2024-05-04" })).total,
  ).toBe(1);
  await event(a, "S", "DELIVERED");
  expect((await report(a)).metrics).toMatchObject({
    rescueRate: 100,
    returnRate: 0,
  });
}, 30000);
