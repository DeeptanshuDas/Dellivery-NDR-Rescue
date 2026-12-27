import { test, expect } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
import {
  ownership,
  remind,
} from "../../apps/backend/src/orchestration/operations";
async function setup() {
  const t = await tenant(),
    f = new Fake();
  f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
  const chat = new Conversations(
    new Pipeline(db, t, f.client(), "key"),
    "key",
    { delay: 0 },
  );
  const id = (await chat.start("A0", "web")).conversation_id;
  return { chat, t, f, id };
}
test("one inbox reminder then escalation without a write", async () => {
  const { chat, t, f } = await setup();
  await Promise.all([remind(chat), remind(chat)]);
  await remind(chat);
  await remind(chat);
  expect(
    (await db.query('select state from "Conversation" where tenant=$1', [t]))
      .rows[0].state,
  ).toBe("NO_RESPONSE");
  expect(
    (await db.query('select * from "Message" where tenant=$1', [t])).rowCount,
  ).toBe(2);
  expect(f.timeline.length).toBe(0);
});
test("claim during model work, cancellation and guarded resume", async () => {
  const { chat, t, f, id } = await setup();
  let release!: () => void, entered!: () => void;
  const wait = new Promise<void>((r) => (release = r)),
    start = new Promise<void>((r) => (entered = r));
  chat.options.model = async () => {
    entered();
    await wait;
    return {};
  };
  const a = chat.send(id, "tomorrow morning");
  await start;
  await ownership(chat, id, "claim");
  release();
  expect((await a).messages).toEqual([]);
  await remind(chat);
  expect(
    (
      await db.query(
        `select status from "Job" where tenant=$1 and kind='reminder'`,
        [t],
      )
    ).rows[0].status,
  ).toBe("CANCELLED");
  expect((await chat.send(id, "yes")).messages).toEqual([]);
  await ownership(chat, id, "resume");
  expect((await chat.send(id, "yes")).messages[0].text).not.toContain(
    "scheduled",
  );
  expect(f.timeline).toHaveLength(0);
});
test("STOP during queued work blocks the booking and syncs suppression", async () => {
  const { chat, id, f, t } = await setup();
  await chat.send(id, "tomorrow morning");
  const work = chat.exec.work.bind(chat.exec);
  let unblock!: () => void, first!: () => void;
  const held = new Promise<void>((r) => (unblock = r)),
    ready = new Promise<void>((r) => (first = r));
  let paused = true;
  chat.exec.work = async (job) => {
    if (paused) {
      paused = false;
      first();
      await held;
    }
    return work(job);
  };
  const action = chat.send(id, "yes");
  await ready;
  const opt = await chat.send(id, "stop");
  unblock();
  expect(opt.messages).toHaveLength(1);
  expect((await action).messages).toEqual([]);
  expect(f.timeline.map((x) => x.action)).toEqual(["opt-out"]);
  expect(
    (await db.query('select synced from "CustomerOptOut" where tenant=$1', [t]))
      .rows[0].synced,
  ).toBeTruthy();
});

test("manual takeover after authorization fences a pending worker", async () => {
  const { chat, id, f } = await setup();
  await chat.send(id, "tomorrow evening");
  const run = chat.exec.work.bind(chat.exec);
  chat.exec.work = async (job) => {
    await ownership(chat, id, "claim");
    return run(job);
  };
  expect((await chat.send(id, "yes")).messages).toHaveLength(0);
  expect(f.calls.filter((x) => x.key)).toHaveLength(0);
});
test("after partial success, resume only the separately reauthorized schedule", async () => {
  const { chat, id, f } = await setup();
  await chat.send(
    id,
    "Address: 42 Example Street, landmark Tower, City, 110001; tomorrow morning",
  );
  f.faults = [200, 200, 200, 200, 200, 422];
  await chat.send(id, "yes");
  await ownership(chat, id, "claim");
  await ownership(chat, id, "resume");
  await chat.send(id, "tomorrow evening");
  await chat.send(id, "yes");
  expect(f.timeline.map((x) => x.action)).toEqual(["address", "reattempt"]);
  expect(
    f.calls.filter((x) => x.key && x.path.endsWith("/address")),
  ).toHaveLength(1);
});
