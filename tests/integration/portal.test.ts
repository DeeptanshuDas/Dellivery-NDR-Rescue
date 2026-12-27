import { expect, test } from "bun:test";
import { db, tenant } from "../db";
import { uuid } from "../../packages/database/src";
import { Fake } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
import { perform } from "../../apps/backend/src/portal/commands";
import { publish, watermark } from "../../apps/backend/src/portal/events";
import { investigation } from "../../apps/backend/src/portal/investigation";

async function setup() {
  const t = await tenant(),
    fake = new Fake();
  fake.items[0].reason_code = "FUTURE_DELIVERY_REQUESTED";
  const chat = new Conversations(
    new Pipeline(db, t, fake.client(), "test"),
    "test",
  );
  const id = (await chat.start("A0", "web")).conversation_id;
  const caseId = (
    await db.query(
      'select rescue from "Conversation" where tenant=$1 and id=$2',
      [t, id],
    )
  ).rows[0].rescue;
  const who = {
    role: "operator" as const,
    actor: "Asha",
    conversation: null,
    tenant: t,
    environment: "demo",
  };
  return { chat, id, caseId, t, who, fake };
}
test("publication follows commit order and both audience watermarks exclude other tenants", async () => {
  const { t, id, who, caseId, chat } = await setup(),
    other = await setup();
  await publish(db, t);
  const first = uuid(),
    second = uuid();
  const insert =
    "insert into \"PortalChange\"(id,tenant,topic,conversation,aggregate) values($1,$2,'case.changed',$3,$3)";
  await db.tx(async (c) => {
    await c.query(insert, [first, t, id]);
    await db.query(insert, [second, t, id]);
    await publish(db, t);
    await db.tx(async (read) =>
      expect(await watermark(read, t, id)).toBe(second),
    );
  });
  await publish(db, t);
  await db.tx(async (c) => {
    expect(await watermark(c, t, id)).toBe(first);
    expect(await watermark(c, other.t, id)).toBeNull();
    expect(
      await investigation(c, t, other.caseId, who, chat.vault),
    ).toBeUndefined();
    const rows = await investigation(c, t, caseId, who, chat.vault);
    expect(rows?.timeline.filter((e) => e.kind === "NORMALIZED")).toHaveLength(
      1,
    );
  });
});
test("a corrected slot during takeover needs fresh consent and rejects stale quick replies", async () => {
  const { chat, id, caseId, who, fake } = await setup();
  await chat.send(id, "tomorrow morning");
  await perform(chat, who, caseId, { op: "claim", version: 0 });
  await chat.send(id, "tomorrow evening");
  await perform(chat, who, caseId, { op: "resume", version: 1, sequence: 4 });
  const row = (
    await db.query('select state,revision from "Conversation" where id=$1', [
      id,
    ])
  ).rows[0];
  expect(row).toEqual({ state: "AWAITING_CONFIRMATION", revision: 2 });
  expect(fake.timeline).toHaveLength(0);
  await expect(
    chat.accept(id, "yes", uuid(), {
      clientMessageId: uuid(),
      revision: 1,
      version: 1,
    }),
  ).rejects.toThrow("STALE");
  await chat.send(id, "yes");
  expect(fake.timeline).toHaveLength(1);
  expect(fake.calls.find((c) => c.key)?.body).toContain("evening");
});
