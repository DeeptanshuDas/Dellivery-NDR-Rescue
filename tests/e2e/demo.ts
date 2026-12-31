import { mkdir } from "node:fs/promises";
import { db, tenant } from "../db";
import { invite } from "../../apps/backend/src/portal/session";
import { Channels } from "../../apps/backend/src/channels";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { app } from "../../apps/backend/src/app";
import { Client } from "../../packages/tms-client/src";
import { remind } from "../../apps/backend/src/orchestration/operations";
import { Executor } from "../../apps/backend/src/execution";
import { randomUUID } from "node:crypto";

const api = process.env.PORTAL_API_ORIGIN || "http://127.0.0.1:3001";
if (new URL(api).hostname !== "127.0.0.1") throw Error("LOOPBACK");
const running = process.argv.includes("--work");
const master = running ? process.env.DEMO_MASTER! : randomUUID(),
  t = running ? process.env.DEMO_TENANT! : await tenant();
const clock =
  process.env.DEMO_WALL_CLOCK === "true"
    ? Date.now
    : () => Date.parse("2026-12-24T08:00:00Z");
const items = Array.from(
  { length: Number(process.env.DEMO_COUNT ?? 24) },
  (_, i) => ({
    awb: "DEMO789" + String(i + 1010),
    ndr_id: "D" + i,
    attempted_at: new Date(
      Date.now() - i * 3600000 - 8 * 86400000,
    ).toISOString(),
    reason_code: [
      "FUTURE_DELIVERY_REQUESTED",
      "CUSTOMER_NOT_REACHABLE",
      "ADDRESS_ISSUE",
      "COD_NOT_READY",
      "CUSTOMER_REFUSED",
    ][i % 5],
    customer: { preferred_language: ["en", "hinglish", "hi", "ta"][i % 4] },
  }),
);
if (!running) {
  await mkdir("data/reports", { recursive: true });
  await db.query(`update "Tenant" set environment='demo' where id=$1`, [t]);
  await db.query(`create table if not exists demo_effects(tenant text,awb text,k text,kind text,body text,created timestamptz default now(),primary key(tenant,k));
create table if not exists demo_faults(tenant text,awb text,mode text,primary key(tenant,awb));create table if not exists demo_requests(tenant text,awb text,k text,kind text,body text)`);
}
const remote = running
  ? undefined
  : Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const u = new URL(req.url),
          path = u.pathname;
        if (req.headers.get("Authorization") !== "Bearer " + t)
          return new Response(null, { status: 401 });
        if (path.endsWith("/ndr"))
          return Response.json({
            items: items.filter(
              (i) =>
                i.awb === u.searchParams.get("awb") &&
                u.searchParams.get("status") === "open",
            ),
            next_page: null,
          });
        if (path.includes("pincodes"))
          return Response.json({ serviceable: !path.endsWith("999999") });
        const [, , , awb, kind] = path.split("/");
        const fault = (
          await db.query(
            "select mode from demo_faults where tenant=$1 and awb=$2",
            [t, awb],
          )
        ).rows[0]?.mode;
        if (req.method === "POST") {
          const key = req.headers.get("Idempotency-Key"),
            body = await req.text(),
            args = [t, awb, key, kind, body];
          await db.query(
            "insert into demo_requests values($1,$2,$3,$4,$5)",
            args,
          );
          if (fault === "reject" && kind === "reattempt")
            return new Response(null, { status: 422 });
          const old = (
            await db.query(
              "select * from demo_effects where tenant=$1 and k=$2",
              [t, key],
            )
          ).rows[0];
          if (old && (old.body !== body || old.kind !== kind))
            return new Response(null, { status: 409 });
          await db.query(
            "insert into demo_effects(tenant,awb,k,kind,body) values($1,$2,$3,$4,$5) on conflict do nothing",
            args,
          );
          if (fault === "restart")
            return Response.json(
              { ok: true },
              { headers: { "X-Demo-Restart": "1" } },
            );
          if (fault === "hold")
            for (let i = 0; i < 120; i++) {
              if (
                !(
                  await db.query(
                    "select 1 from demo_faults where tenant=$1 and awb=$2 and mode='hold'",
                    [t, awb],
                  )
                ).rowCount
              )
                break;
              await Bun.sleep(100);
            }
          if (fault === "loss" || fault === "hide")
            return new Response(
              new ReadableStream({
                start(c) {
                  c.enqueue(new TextEncoder().encode("{"));
                  setTimeout(() => c.error(Error("drop")), 60);
                },
              }),
              {
                headers: {
                  "Content-Type": "application/json",
                  "Content-Length": "128",
                },
              },
            );
          return Response.json({ ok: true });
        }
        const rows =
          fault === "hide"
            ? []
            : (
                await db.query(
                  "select * from demo_effects where tenant=$1 and awb=$2 order by created",
                  [t, awb],
                )
              ).rows;
        const body = (kind: string) =>
          JSON.parse(rows.find((r) => r.kind === kind)?.body ?? "null");
        return Response.json({
          awb,
          status: body("reattempt")
            ? "REATTEMPT_SCHEDULED"
            : body("rto")
              ? "RTO_CONFIRMED"
              : "NDR",
          next_attempt: body("reattempt"),
          payment_mode: body("payment-mode") ? "PREPAID_PENDING" : "COD",
          address: body("address") ?? undefined,
          opted_out: !!body("opt-out"),
          timeline: rows.map((r) => ({
            id: r.k,
            action: r.kind,
            applied: true,
            idempotency_key: r.k,
          })),
        });
      },
    });
const provider = remote?.url.href ?? process.env.DEMO_PROVIDER!;
if (new URL(provider).hostname !== "127.0.0.1") throw Error("LOOPBACK");
const client = new Client({
  master,
  secret: () => t,
  now: clock,
  permit: async () => 0,
  fetch: async (url, init) => {
    const response = await fetch(
      new URL(url.pathname + url.search, provider),
      init,
    );
    if (running && response.headers.has("X-Demo-Restart")) process.exit(77);
    return response;
  },
});
const p = new Pipeline(db, t, client, master, 2500);
const channels = new Channels(db, master, false, p, {
  policy: { prepaid: true },
});
if (running) {
  const e = new Executor(p, master, async () => false);
  const stalled = async () => {
    for (let i = 0; i < 100; i++) {
      if (
        !(
          await db.query(
            "select 1 from demo_faults where tenant=$1 and mode='pause'",
            [t],
          )
        ).rowCount
      )
        break;
      await Bun.sleep(100);
    }
    return {};
  };
  channels.web.options.attempts = 1;
  let nextHeartbeat = 0;
  while (true) {
    channels.web.options.model = (
      await db.query(
        "select 1 from demo_faults where tenant=$1 and mode='pause'",
        [t],
      )
    ).rowCount
      ? stalled
      : undefined;
    await channels.recover(5);
    await remind(channels.web);
    await p.work((j) => e.executeAction(j));
    if (Date.now() >= nextHeartbeat) {
      await db.query(
        'update "Tenant" set heartbeat=clock_timestamp() where id=$1',
        [t],
      );
      nextHeartbeat = Date.now() + 15000;
    }
    await Bun.sleep(120);
  }
} else {
  async function prepare(item: (typeof items)[number], i: number) {
    const { conversation_id: id } = await channels.web.start(item.awb, "web");
    const row = (
      await db.query('select rescue from "Conversation" where id=$1', [id])
    ).rows[0];
    await db.query(
      'update "Shipment" set brand=$3 where tenant=$1 and awb=$2',
      [t, item.awb, ["Willow", "Northstar", "Casa", "Indigo"][i % 4]],
    );
    return {
      id,
      caseId: row.rescue,
      awb: item.awb,
      customer: await invite(db, t, "customer", "customer", id, 120),
    };
  }
  // Keep case indices stable while matching the client's three in-flight requests.
  const cases = [];
  for (let start = 0; start < items.length; start += 3) {
    const batch = items.slice(start, start + 3);
    cases.push(
      ...(await Promise.all(batch.map((item, i) => prepare(item, start + i)))),
    );
  }
  const issue = (actor: string, role: "viewer" | "operator" | "supervisor") =>
    invite(db, t, actor, role, null, 120);
  const links = {
    pid: process.pid,
    t,
    cases,
    ops: await issue("Asha", "operator"),
    second: await issue("Ravi", "supervisor"),
    viewer: await issue("Nila", "viewer"),
  };
  await Bun.write("data/reports/portal-demo.json", JSON.stringify(links));
  const launch = () =>
    Bun.spawn([process.execPath, "tests/e2e/demo.ts", "--work"], {
      env: {
        ...process.env,
        DEMO_MASTER: master,
        DEMO_PROVIDER: provider,
        DEMO_TENANT: t,
      },
      stdout: "inherit",
      stderr: "inherit",
    });
  let worker = launch();
  async function supervise() {
    while (true) {
      await Bun.write("data/reports/demo-worker.txt", String(worker.pid));
      if ((await worker.exited) !== 77) return;
      worker = launch();
    }
  }
  void supervise();
  process.on("exit", () => worker.kill());
  if (process.argv.includes("--suite")) {
    process.stdin.on("end", () => process.exit(0));
    process.stdin.resume();
  }
  async function ready() {
    const result = await db.query(
      `select 1 from "Tenant" where id=$1 and environment='demo' and blocked is null
       and heartbeat > clock_timestamp() - interval '120 seconds'`,
      [t],
    );
    if (!result.rowCount || worker.exitCode !== null)
      throw Error("UNAVAILABLE");
  }
  Bun.serve({
    hostname: "127.0.0.1",
    port: Number(new URL(api).port),
    idleTimeout: 150,
    fetch: app(ready, {
      demo: true,
      worker: true,
      simulatedCarrier: true,
      p,
      channels,
      ops: randomUUID(),
      hook: randomUUID(),
    }).fetch,
  });
  console.log(
    "Demo ready. Open private invitations from data/reports/portal-demo.json.",
  );
}
