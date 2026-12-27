import { expect, test } from "bun:test";
import { db, tenant } from "../db";
import { provider } from "./provider";
import { app } from "../../apps/backend/src/app";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Channels } from "../../apps/backend/src/channels";
import { Fake } from "../fake";

async function child(args: string[], point: string, web = false) {
  const proc = Bun.spawn(
    [
      process.execPath,
      "tests/crash/child.ts",
      ...args,
      point,
      web ? "web" : "eval",
    ],
    { stdout: "pipe", stderr: "inherit" },
  );
  const timer = setTimeout(() => proc.kill("SIGKILL"), 20000);
  try {
    if (point === "run") {
      expect(await proc.exited).toBe(0);
      return;
    }
    const line = await proc.stdout.getReader().read();
    expect(new TextDecoder().decode(line.value)).toContain("BARRIER " + point);
    proc.kill("SIGKILL");
    expect(await proc.exited).not.toBe(0);
  } finally {
    clearTimeout(timer);
    if (proc.exitCode === null) proc.kill("SIGKILL");
  }
}
for (const point of [
  "confirmation",
  "claim",
  "marker",
  "http",
  "loss",
  "address",
  "checkpoint",
  "delay",
  "transient",
])
  test(
    "HTTP restart " + point,
    async () => {
      const master = crypto.randomUUID(),
        credential = crypto.randomUUID(),
        t = await tenant(),
        f = new Fake();
      const { server, effects, posts } = await provider(point, credential);
      const p = new Pipeline(db, t, f.client(), master);
      const settings = { waitForWorker: false, timeoutMs: 45000 };
      const channels = new Channels(db, master, true, p, settings, {
        now: () => f.time,
        fetch: (url, init) =>
          fetch(new URL(url.pathname + url.search, server.url), init),
      });
      const api = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        idleTimeout: 60,
        fetch: app(async () => {}, { p, channels, ops: "ops", hook: "hook" })
          .fetch,
      });
      const post = async (body: object, path = "") => {
        const r = await fetch(
          new URL("/api/eval/conversations" + path, api.url),
          { method: "POST", body: JSON.stringify(body) },
        );
        expect(r.status).toBe(200);
        return await r.json();
      };
      try {
        const start = await post({ awb: "A0", tms_api_key: credential });
        expect(Object.keys(start).sort()).toEqual([
          "conversation_id",
          "messages",
        ]);
        const id = start.conversation_id,
          path = "/" + id + "/messages";
        const tenantId = (await channels.resolve(id, "eval")).p.tenant;
        const args = [id, t, master, String(server.url)];
        await post(
          {
            text:
              point === "address"
                ? "Address: 22 Test Street, landmark Tower, City, 110001; tomorrow morning"
                : "tomorrow morning",
          },
          path,
        );
        settings.waitForWorker = true;
        const answer = post({ text: "yes" }, path);
        for (let i = 0; i < 200; i++) {
          if (
            (
              await db.query(
                'select id from "ConversationTurn" where tenant=$1 and ordinal=2',
                [tenantId],
              )
            ).rowCount
          )
            break;
          await Bun.sleep(10);
        }
        if (!["delay", "transient"].includes(point)) {
          await child(args, point);
          const state = (
            await db.query(
              // A verified address and its pending reattempt coexist at this barrier.
              'select status from "ActionExecution" where tenant=$1 and kind=$2',
              [tenantId, point === "address" ? "address" : "reattempt"],
            )
          ).rows[0];
          if (point === "address") {
            const next = await db.query(
              `select status from "ActionExecution" where tenant=$1 and kind='reattempt'`,
              [tenantId],
            );
            expect(next.rows).toEqual([{ status: "PENDING" }]);
          }
          expect(state.status).toBe(
            ["confirmation", "claim"].includes(point)
              ? "PENDING"
              : ["checkpoint", "address"].includes(point)
                ? "VERIFIED"
                : "IN_FLIGHT",
          );
        }
        await child(args, "run");
        const reply = await answer;
        expect(Object.keys(reply)).toEqual(["messages"]);
        expect(reply.messages).toHaveLength(1);
        expect(reply.messages[0].text).toContain("scheduled");
        const actual = await effects(),
          attempts = await posts();
        const count = point === "address" ? 2 : 1;
        expect(actual.map((e) => e.kind)).toEqual(
          count === 2 ? ["address", "reattempt"] : ["reattempt"],
        );
        expect(attempts).toHaveLength(point === "transient" ? 2 : count);
        expect(new Set(attempts.map((e) => e.k)).size).toBe(count);
        expect(new Set(attempts.map((e) => e.body)).size).toBe(count);
        const rows = (
          await db.query(
            'select key,evidence,reason,status from "ActionExecution" where tenant=$1',
            [tenantId],
          )
        ).rows;
        expect(rows.length).toBe(count);
        for (const r of rows) {
          expect(r.status).toBe("VERIFIED");
          expect(r.reason).toBe("NEW_EVENT_AND_STATE");
          expect(r.evidence).toBeTruthy();
          expect(actual.some((a) => a.k === r.key)).toBe(true);
        }
        expect(
          (
            await db.query(
              `select id from "Message" where tenant=$1 and redacted='VERIFIED'`,
              [tenantId],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await db.query('select * from "Reminder" where tenant=$1', [
              tenantId,
            ])
          ).rowCount,
        ).toBe(0);
        const timeline = (
          await db.query(
            'select kind from "TimelineEvent" where tenant=$1 order by recorded,ctid',
            [tenantId],
          )
        ).rows.map((r) => r.kind);
        const order = [
          "CONFIRMED",
          "PENDING",
          "IN_FLIGHT",
          "VERIFIED",
          "PLAN_VERIFIED",
          "RESOLVED",
        ];
        expect(
          timeline
            .filter((x) => order.includes(x))
            .filter((x, i, a) => a.indexOf(x) === i),
        ).toEqual(order);
        console.log(
          point,
          "POSTs",
          attempts.length,
          "effects",
          actual.length,
          point === "loss" ? timeline.join(" -> ") : "",
        );
      } finally {
        await api.stop(true);
        await server.stop(true);
      }
    },
    60000,
  );

for (const point of ["offline", "reminder", "reply"])
  test(
    "web restart " + point,
    async () => {
      const t = await tenant(),
        f = new Fake(),
        master = crypto.randomUUID();
      const chat = new Channels(
        db,
        master,
        false,
        new Pipeline(db, t, f.client(), master),
        { delay: 0 },
      ).web;
      const id = (await chat.start("A0", "web")).conversation_id;
      const args = [id, t, master, "http://127.0.0.1"];
      if (point === "reply") await chat.send(id, "tomorrow morning");
      else if (point === "reminder") await child(args, "reminder", true);
      await child(args, "run", true);
      const n = (
        await db.query(
          `select * from "Message" where tenant=$1 and redacted='REMINDER'`,
          [t],
        )
      ).rowCount;
      expect(n).toBe(point === "reply" ? 0 : 1);
      console.log(point, "visible reminders", n);
    },
    45000,
  );
