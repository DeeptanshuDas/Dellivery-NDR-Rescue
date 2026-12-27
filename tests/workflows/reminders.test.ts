import { expect, test } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import {
  Conversations,
  type DeliveryAdapter,
} from "../../apps/backend/src/orchestration/conversation";
import {
  remind,
  ownership,
} from "../../apps/backend/src/orchestration/operations";
async function setup(delivery?: DeliveryAdapter, language = "en") {
  const f = new Fake(),
    t = await tenant();
  f.items[0].customer = { preferred_language: language };
  const chat = new Conversations(
    new Pipeline(db, t, f.client(), "key"),
    "key",
    { delay: 0, observation: 0, delivery },
  );
  const id = (await chat.start("A0", delivery ? "external" : "web"))
    .conversation_id;
  const cycles = async () =>
    (await db.query('select * from "Reminder" where tenant=$1', [t])).rows;
  return { f, t, chat, id, cycles };
}
test("reply commits first, even with model paused, cancels overdue reminder", async () => {
  const { chat, id, cycles } = await setup();
  const gate = Promise.withResolvers<void>(),
    ready = Promise.withResolvers<void>();
  chat.options.model = async () => {
    ready.resolve();
    await gate.promise;
    return {};
  };
  const send = chat.send(id, "tomorrow morning");
  await ready.promise;
  try {
    await remind(chat);
    expect((await cycles())[0]).toMatchObject({
      status: "CANCELLED",
      reason: "REPLY",
    });
  } finally {
    gate.resolve();
  }
  await send;
});
test("reminder commits first, localized once, reply cancels expiry", async () => {
  for (const language of ["en", "ta", "hi", "hinglish", "ta-latin"]) {
    const { t, chat, id, cycles } = await setup(undefined, language);
    expect((await chat.start("A0", "web")).conversation_id).toBe(id);
    await remind(chat);
    await chat.send(id, "tomorrow morning");
    await remind(chat);
    const [cycle] = await cycles();
    expect(cycle.status).toBe("SENT");
    const messages = await db.query(
      `select id,encrypted from "Message" where tenant=$1 and redacted='REMINDER'`,
      [t],
    );
    expect(messages.rowCount).toBe(1);
    expect(
      chat.vault.open<string>(cycle.id, messages.rows[0].encrypted),
    ).toMatch(
      language === "ta"
        ? /\p{Script=Tamil}/u
        : language === "hi"
          ? /\p{Script=Devanagari}/u
          : /\?/,
    );
  }
});
test("closure cancels, silence cannot imply RTO, late reply rechecks shipment", async () => {
  const a = await setup();
  await db.tx((c) => a.chat.p.ingestNdrEvent(c, a.f.items[0], "closed"));
  expect((await a.cycles())[0].reason).toBe("CLOSURE");
  const { chat, id, f } = await setup();
  await remind(chat);
  await remind(chat);
  f.status = "delivered";
  expect((await chat.send(id, "tomorrow morning")).messages).toEqual([]);
  expect(f.timeline.length).toBe(0);
});
test("external acceptance anchors due time, lost reminder receipt recovered without resend", async () => {
  const sent = new Set<string>();
  const { chat, t, cycles } = await setup({
    deduplicates: false,
    async send(id) {
      if (sent.has(id)) throw Error();
      sent.add(id);
      if (sent.size === 2) throw Error();
      return "initial";
    },
    async receipt(id) {
      return sent.has(id) ? "receipt" : null;
    },
  });
  expect(await cycles()).toHaveLength(0);
  await remind(chat);
  expect((await cycles())[0].status).toBe("PENDING");
  await remind(chat);
  await remind(chat);
  await db.query(
    `update "Job" set available=now() where tenant=$1 and status='RETRY_WAIT'`,
    [t],
  );
  await remind(chat);
  expect((await cycles())[0].status).toBe("SENT");
  expect(sent.size).toBe(2);
});
test("no provider dedupe or receipt leaves one uncertain handoff", async () => {
  let calls = 0;
  const { chat, t } = await setup({
    deduplicates: false,
    async send() {
      calls++;
      throw Error();
    },
  });
  await remind(chat);
  await remind(chat);
  expect(calls).toBe(1);
  expect(
    (await db.query('select delivery from "Message" where tenant=$1', [t]))
      .rows[0].delivery,
  ).toBe("UNCERTAIN");
});
for (const mode of ["claim", "stop"])
  test(mode + " fences work blocked at the write permit", async () => {
    const t = await tenant(),
      f = new Fake();
    f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
    const hold = Promise.withResolvers<void>(),
      entered = Promise.withResolvers<void>();
    let count = 0;
    const chat = new Conversations(
      new Pipeline(
        db,
        t,
        f.client(async () => {
          if (++count === 4) {
            entered.resolve();
            await hold.promise;
          }
          return 0;
        }),
        "secret",
      ),
      "secret",
    );
    const id = (await chat.start("A0", "web")).conversation_id;
    await chat.send(id, "tomorrow evening");
    const run = chat.send(id, "yes");
    await entered.promise;
    try {
      if (mode === "claim") await ownership(chat, id, "claim");
      else await chat.send(id, "stop");
    } finally {
      hold.resolve();
    }
    expect((await run).messages).toHaveLength(0);
    expect(f.timeline.map((e) => e.action)).toEqual(
      mode === "claim" ? [] : ["opt-out"],
    );
  });
