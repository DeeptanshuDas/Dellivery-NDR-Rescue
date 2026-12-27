import { expect, test } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
import { classifyEvidence } from "../../apps/backend/src/execution";
import { shipment, type Action } from "../../packages/contracts/src";
async function offered() {
  const f = new Fake(),
    t = await tenant();
  f.items[0].reason_code = "FUTURE_DELIVERY_REQUESTED";
  const p = new Pipeline(db, t, f.client(), "secret"),
    chat = new Conversations(p, "secret");
  const id = (await chat.start("A0", "web")).conversation_id;
  await chat.send(id, "today evening");
  return { f, t, p, chat, id };
}
test("duplicate yes without IDs joins one execution", async () => {
  const { f, t, chat, id } = await offered();
  await Promise.all([chat.send(id, "yes"), chat.send(id, "yes")]);
  expect(f.timeline.length).toBe(1);
  expect(
    (await db.query('select * from "ActionExecution" where tenant=$1', [t]))
      .rowCount,
  ).toBe(1);
});
test("IST rollover before first dispatch asks again", async () => {
  const { f, chat, id } = await offered();
  const work = chat.exec.work.bind(chat.exec);
  chat.exec.work = async (ref) => {
    f.time = Date.parse("2026-12-24T18:30:00Z");
    return work(ref);
  };
  expect((await chat.send(id, "yes")).messages[0].text).toContain("When else");
  expect(f.timeline.length).toBe(0);
});
test("repeated throttles persist availability without spending failure budget", async () => {
  const { t, chat, id, f } = await offered();
  const run = chat.exec.work.bind(chat.exec);
  let n = 0;
  chat.exec.work = async (ref) => {
    if (n++ < 6) {
      f.faults = [200, 429];
      await run(ref);
      const r = await db.query(
        `update "Job" set available=now() where tenant=$1 and ref=$2 and available>now()+interval '1 second' and failures=0 returning id`,
        [t, ref],
      );
      expect(r.rowCount).toBe(1);
      return true;
    }
    return run(ref);
  };
  expect((await chat.send(id, "yes")).messages[0].text).toContain("scheduled");
  expect(new Set(f.calls.filter((x) => x.key).map((x) => x.key)).size).toBe(1);
  expect(f.timeline).toHaveLength(1);
});
test("auth circuit stops credential, no blind retries", async () => {
  const { f, t, chat, id } = await offered();
  f.faults = [200, 401];
  await chat.send(id, "yes");
  expect(
    (await db.query('select blocked from "Tenant" where id=$1', [t])).rows[0]
      .blocked,
  ).toBeTruthy();
  expect(f.timeline.length).toBe(0);
});
test("frozen unkeyed fixtures require new paired evidence for every operation", () => {
  for (const [input, event, state] of [
    [
      {
        kind: "address",
        body: {
          line1: "Test",
          city: "Test",
          landmark: "Test",
          pincode: "110001",
        },
      },
      "ADDRESS_UPDATED",
      {
        address: {
          line1: "Test",
          city: "Test",
          landmark: "Test",
          pincode: "110001",
        },
      },
    ],
    [
      { kind: "payment-mode", body: { mode: "prepaid" } },
      "PAYMENT_LINK_SENT",
      { payment_mode: "PREPAID_PENDING" },
    ],
    [
      { kind: "rto", body: { reason: "test" } },
      "RTO_CONFIRMED",
      { status: "RTO_CONFIRMED" },
    ],
    [{ kind: "opt-out", body: {} }, "CUSTOMER_OPTED_OUT", { opted_out: true }],
  ] as [Action, string, object][]) {
    const s = Object.freeze(
      shipment.parse({
        awb: "A",
        status: "NDR",
        ...state,
        timeline: [{ event, detail: "test", at: "2026-01-01T00:00:00Z" }],
      }),
    );
    const row = { key: "k", kind: input.kind, baseline: "[]" };
    expect(classifyEvidence(row, s, input).status).toBe("VERIFIED");
    expect(
      classifyEvidence(
        { ...row, baseline: JSON.stringify([s.timeline[0].id]) },
        s,
        input,
      ).status,
    ).toBe("PENDING_VISIBILITY");
    expect(
      classifyEvidence(
        row,
        { ...s, timeline: [...s.timeline, ...s.timeline] },
        input,
      ).status,
    ).toBe("CONFLICT");
    expect(classifyEvidence(row, undefined, input).status).toBe("INCONCLUSIVE");
    expect(classifyEvidence(row, undefined, input, true).status).toBe(
      "DEFINITIVE_REJECTION",
    );
  }
});
