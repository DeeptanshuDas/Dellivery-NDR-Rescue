import { test, expect } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
async function setup(address = false) {
  const t = await tenant(),
    f = new Fake();
  if (!address) f.items[0].reason_code = "FUTURE_DELIVERY_REQUESTED";
  const p = new Pipeline(db, t, f.client(), "secret");
  const chat = new Conversations(p, "secret");
  const id = (await chat.start("A0", "eval")).conversation_id;
  return {
    t,
    f,
    p,
    chat,
    id,
    send: (s: string, key?: string) => chat.send(id, s, key),
  };
}
test("lost acknowledgement, concurrent duplicate sources, restart, late STOP", async () => {
  const { f, p, id, send, t } = await setup();
  await send("tomorrow evening");
  f.faults = [200, "drop"];
  const [a, b] = await Promise.all([send("yes", "one"), send("yes", "one")]);
  expect(a).toEqual(b);
  expect(a.messages[0].text).toContain("scheduled");
  const restart = new Conversations(p, "secret");
  expect(await restart.send(id, "yes", "one")).toEqual(a);
  expect((await send("yes")).messages).toEqual([]);
  expect((await send("STOP")).messages.length).toBe(1);
  expect((await send("STOP")).messages.length).toBe(0);
  expect(f.timeline.map((x) => x.action)).toEqual(["reattempt", "opt-out"]);
  expect(
    (await db.query('select * from "ConversationTurn" where tenant=$1', [t]))
      .rowCount,
  ).toBe(5);
});
test("partial address and rejected reattempt stay separate", async () => {
  const { f, send, t } = await setup(true);
  const a = await send(
    "Address: 22 Test Street, landmark Tower, City, 110001; tomorrow morning",
  );
  expect(a.messages[0].text).toContain("Tower");
  f.faults = [200, 200, 200, 200, 200, 422];
  expect((await send("yes")).messages[0].text).toContain("unconfirmed");
  expect(f.timeline.map((x) => x.action)).toEqual(["address"]);
  expect(
    (await db.query('select status from "ResolutionPlan" where tenant=$1', [t]))
      .rows[0].status,
  ).toBe("PARTIAL");
  expect((await send("yes")).messages).toEqual([]);
});
test("STOP bypasses a stalled model and supersedes drafts", async () => {
  const { chat, f, id, send } = await setup();
  await send("tomorrow evening");
  let release!: () => void, started!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve)),
    ready = new Promise<void>((resolve) => (started = resolve));
  chat.options.model = async () => {
    started();
    await held;
    return {};
  };
  const slow = send("today morning");
  await ready;
  const out = await chat.send(id, " STOP ");
  release();
  expect(out.messages[0].text).toContain("stopped");
  expect((await slow).messages).toEqual([]);
  expect((await send("yes")).messages).toEqual([]);
  expect(f.timeline.map((x) => x.action)).toEqual(["opt-out"]);
});

test("restart after durable consent, conflicting turn and stale worker fence", async () => {
  const { f, id, p, chat, send, t } = await setup();
  await send("tomorrow morning");
  let paused!: () => void, release!: () => void;
  const ready = new Promise<void>((r) => (paused = r)),
    blocked = new Promise<void>((r) => (release = r));
  const run = chat.exec.work.bind(chat.exec);
  chat.exec.work = async (job) => {
    paused();
    await blocked;
    return run(job);
  };
  const inProgress = send("yes", "confirmed");
  await ready;
  expect((await send("return it")).messages).toHaveLength(1);
  const recovered = new Conversations(p, "secret");
  const result = await recovered.send(id, "yes", "confirmed");
  release();
  expect(await inProgress).toEqual(result);
  expect(f.calls.filter((x) => x.key)).toHaveLength(0);
  expect(result.messages).toHaveLength(0);
  const history = (
    await db.query('select kind from "TimelineEvent" where tenant=$1', [t])
  ).rows.map((r) => r.kind);
  for (const kind of ["RECEIVED", "CONFIRMED", "PENDING", "PLAN_NEEDS_REVIEW"])
    expect(history).toContain(kind);
});
test("customer changes the pending offer, approval applies only to the replacement", async () => {
  const { f, t, send } = await setup();
  await send("tomorrow morning");
  await send("today evening");
  expect(f.timeline).toHaveLength(0);
  await send("haan");
  expect(JSON.parse(String(f.calls.find((x) => x.key)?.body))).toMatchObject({
    date: "2026-12-24",
    slot: "evening",
  });
  expect(
    (
      await db.query(
        'select status from "ResolutionPlan" where tenant=$1 order by revision',
        [t],
      )
    ).rows.map((r) => r.status),
  ).toEqual(["SUPERSEDED", "VERIFIED"]);
});
test("outage after local STOP, recovery persists the same acknowledgement", async () => {
  const { f, p, id, chat, send, t } = await setup();
  chat.options.timeoutMs = 120;
  f.faults = [500, 500, 500];
  const ack = await send("STOP", "interrupt");
  expect(ack.messages[0].text).toContain("stopped");
  expect(
    (await db.query('select synced from "CustomerOptOut" where tenant=$1', [t]))
      .rows[0].synced,
  ).toBeNull();
  expect((await send("tomorrow morning")).messages).toHaveLength(0);
  await db.query(
    `update "Job" set available=now() where tenant=$1 and status='RETRY_WAIT'`,
    [t],
  );
  f.faults = [];
  const resumed = new Conversations(p, "secret");
  expect(await resumed.send(id, "STOP", "interrupt")).toEqual(ack);
  expect(f.timeline.map((x) => x.action)).toEqual(["opt-out"]);
  expect(
    (
      await db.query(
        `select id from "Message" where tenant=$1 and redacted='STOP'`,
        [t],
      )
    ).rowCount,
  ).toBe(1);
});
