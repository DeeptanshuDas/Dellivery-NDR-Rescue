import { expect, test } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Conversations } from "../../apps/backend/src/orchestration/conversation";
import { ownership } from "../../apps/backend/src/orchestration/operations";

test("worker-only startup recovers a due web reminder without any remote credential access", async () => {
  const t = await tenant(),
    master = crypto.randomUUID(),
    f = new Fake();
  const chat = new Conversations(
    new Pipeline(db, t, f.client(), master),
    master,
    { delay: 0 },
  );
  await chat.start("A0", "web");
  await db.query(
    `update "Tenant" set credential='env:TMS_API_KEY',blocked=now() where id=$1`,
    [t],
  );
  const worker = Bun.spawn(
    [process.execPath, "apps/backend/src/index.ts", "--worker-only"],
    {
      env: {
        ...process.env,
        AI_PROVIDER: "local",
        WORKER_ENABLED: "false",
        ENABLE_EVAL_HOOKS: "false",
        TENANT_ID: t,
        TMS_API_KEY: "inert",
        MASTER_KEY: master,
        OPS_TOKEN: crypto.randomUUID(),
        WEBHOOK_TOKEN: crypto.randomUUID(),
        LOG_LEVEL: "silent",
      },
      stderr: "inherit",
    },
  );
  try {
    for (let i = 0; i < 100; i++) {
      const sent = await db.query(
        `select id from "Reminder" where tenant=$1 and status='SENT'`,
        [t],
      );
      if (sent.rowCount) break;
      await Bun.sleep(100);
    }
    expect(
      (
        await db.query(
          `select id from "Message" where tenant=$1 and redacted='REMINDER'`,
          [t],
        )
      ).rowCount,
    ).toBe(1);
    expect(
      (await db.query('select heartbeat from "Tenant" where id=$1', [t]))
        .rows[0].heartbeat,
    ).toBeTruthy();
    expect(
      (await db.query('select * from "SyncRun" where tenant=$1', [t])).rowCount,
    ).toBe(0);
  } finally {
    worker.kill("SIGKILL");
    await worker.exited;
  }
}, 20000);

test("a takeover after dispatch leaves verification running and suppresses the reply", async () => {
  const f = new Fake(),
    t = await tenant(),
    p = new Pipeline(db, t, f.client(), "secret");
  f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
  const chat = new Conversations(p, "secret"),
    id = (await chat.start("A0", "web")).conversation_id;
  await chat.send(id, "tomorrow morning");
  const client = p.client.forJob.bind(p.client);
  const reached = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  p.client.forJob = (signal) => {
    const c = client(signal),
      write = c.write.bind(c);
    c.write = async (...args) => {
      const r = await write(...args);
      reached.resolve();
      await release.promise;
      return r;
    };
    return c;
  };
  const send = chat.send(id, "yes");
  await reached.promise;
  try {
    await ownership(chat, id, "claim");
  } finally {
    release.resolve();
  }
  expect((await send).messages).toEqual([]);
  expect(f.timeline.length).toBe(1);
  expect(
    (
      await db.query('select status from "ActionExecution" where tenant=$1', [
        t,
      ])
    ).rows[0].status,
  ).toBe("VERIFIED");
});
