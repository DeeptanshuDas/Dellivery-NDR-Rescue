import { expect, test } from "bun:test";
import { Fake } from "../fake";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { app } from "../../apps/backend/src/app";
import { Channels } from "../../apps/backend/src/channels";
test("exact hooks, flag, credential isolation, duplicate start and real ledger join", async () => {
  const a = new Fake(),
    b = new Fake(),
    master = crypto.randomUUID(),
    logs: object[] = [];
  for (const f of [a, b]) f.items[0].reason_code = "CUSTOMER_NOT_REACHABLE";
  const p = new Pipeline(db, await tenant(), a.client(), master);
  const api = (enabled: boolean) =>
    app(async () => {}, {
      p,
      ops: "ops",
      hook: "hook",
      log: (x) => logs.push(x),
      channels: new Channels(
        db,
        master,
        enabled,
        p,
        {},
        {
          now: () => a.time,
          fetch: (url, i) => {
            const bearer = new Headers(i.headers).get("Authorization");
            if (bearer === "Bearer CANARY_KEY_A") return a.fetch(url, i);
            if (bearer === "Bearer CANARY_KEY_B") return b.fetch(url, i);
            return Promise.resolve(new Response(null, { status: 401 }));
          },
        },
      ),
    });
  const serve = (enabled: boolean) =>
    Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: api(enabled).fetch });
  const on = serve(true),
    off = serve(false);
  try {
    const post = (body: object, path = "", server = on) =>
      fetch(new URL("/api/eval/conversations" + path, server.url), {
        method: "POST",
        body: JSON.stringify(body),
      });
    const start = { awb: "A0", tms_api_key: "CANARY_KEY_A" };
    expect((await post(start, "", off)).status).toBe(404);
    expect((await post({ ...start, awb: "../" })).status).toBe(400);
    expect((await post({ ...start, awb: "missing" })).status).toBe(404);
    expect((await post({ ...start, tms_api_key: "wrong_key" })).status).toBe(
      401,
    );
    expect((await post({ text: "yes" }, "/bad/messages")).status).toBe(400);
    const starts = await Promise.all([post(start), post(start)]);
    const first = await starts[0].json();
    expect(first).toEqual(await starts[1].json());
    expect(Object.keys(first).sort()).toEqual(["conversation_id", "messages"]);
    const other = await (
      await post({ ...start, tms_api_key: "CANARY_KEY_B" })
    ).json();
    expect(other.conversation_id).not.toBe(first.conversation_id);
    const path = "/" + first.conversation_id + "/messages";
    expect((await post({ text: "yes", awb: "B" }, path)).status).toBe(400);
    const answer = await (
      await post({ text: "tomorrow morning" }, path)
    ).json();
    expect(Object.keys(answer)).toEqual(["messages"]);
    expect(Object.keys(answer.messages[0])).toEqual(["text"]);
    expect(a.timeline).toHaveLength(0);
    a.faults = [200, "drop"];
    const result = await (await post({ text: "yes" }, path)).json();
    expect(result.messages[0].text).toContain("scheduled");
    expect(a.timeline).toHaveLength(1);
    expect(b.timeline).toHaveLength(0);
    const otherPath = "/" + other.conversation_id + "/messages";
    await post({ text: "today evening" }, otherPath);
    const second = await (await post({ text: "yes" }, otherPath)).json();
    expect(second.messages[0].text).toContain("evening");
    expect(b.timeline).toHaveLength(1);
    expect(a.timeline[0].idempotency_key).not.toBe(
      b.timeline[0].idempotency_key,
    );
    const joined = await db.query(
      `select distinct v.tenant from "Conversation" v join "ResolutionPlan" p on (v.tenant,v.id)=(p.tenant,p.conversation) join "ResolutionStep" s on (p.tenant,p.id)=(s.tenant,s.plan) join "ActionExecution" a on (s.tenant,s.execution)=(a.tenant,a.id) join "Job" j on (a.tenant,a.id)=(j.tenant,j.ref) where v.id=any($1) and a.status='VERIFIED' and j.status='SUCCEEDED'`,
      [[first.conversation_id, other.conversation_id]],
    );
    expect(joined.rowCount).toBe(2);
    expect(JSON.stringify(logs)).not.toContain("CANARY");
    await db.query(`update "Conversation" set expires=now() where id=$1`, [
      first.conversation_id,
    ]);
    expect((await post({ text: "yes" }, path)).status).toBe(404);
  } finally {
    await Promise.all([on.stop(true), off.stop(true)]);
  }
});
