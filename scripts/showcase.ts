import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
} from "node:fs";
import { z } from "zod";
import { db } from "../tests/db";
import { uuid, limiter, Vault } from "../packages/database/src";
import { parse } from "dotenv";
import { Client, TmsError } from "../packages/tms-client/src";
import { Pipeline } from "../apps/backend/src/ingestion";
import { Channels } from "../apps/backend/src/channels";
import { app } from "../apps/backend/src/app";
import { invite, origin } from "../apps/backend/src/portal/session";
import { remind } from "../apps/backend/src/orchestration/operations";
import { runMatrix, portalLogin } from "./showcase-matrix";
import { Fake } from "../tests/fake";
import { events } from "../packages/evaluation/src/dataset/loader";

const archive = "data/reports/showcase/";
const runId = process.env.SHOWCASE_RUN_ID;
const root = runId ? archive + "runs/" + z.uuid().parse(runId) + "/" : archive;
mkdirSync(root, { recursive: true });
const mode = process.argv[2],
  offline = mode === "offline",
  fixture = mode === "fixture";
const write = (name: string, x: unknown) => {
  const path = root + name + ".json";
  writeFileSync(path + ".tmp", JSON.stringify(x, null, 2), { mode: 0o600 });
  renameSync(path + ".tmp", path);
};
const read = (name: string) =>
  JSON.parse(readFileSync(root + name + ".json", "utf8"));
const has = (name: string) => existsSync(root + name + ".json");
const check = (ok: unknown, msg: string) => {
  if (!ok) throw Error(msg);
};
const base = "https://d2fx6o52qv8n2b.cloudfront.net/";
const now = () => new Date().toISOString();
const keySchema = z.string().regex(/^[\x21-\x7e]{8,256}$/);
const credentials = z.strictObject({
  key: keySchema,
  master: z.uuid(),
  tenant: z.uuid(),
});
async function verifyDocs() {
  const docs = await fetch(base, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  const content = await docs.text();
  check(
    docs.ok &&
      [
        "/v1/sandbox/tenants",
        "/v1/ndr",
        "/v1/shipments",
        "Idempotency-Key",
      ].every((x) => content.includes(x)),
    "CHECK_DOCS",
  );
}
const dedicated = process.argv.includes("--dedicated");
const binding = z.strictObject({
  tenant: z.uuid(),
  master: z.uuid(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
function projectKey() {
  const key = keySchema.safeParse(parse(readFileSync(".env")).TMS_API_KEY);
  if (!key.success) throw Error("DEDICATED_KEY_REQUIRED");
  return key.data;
}
async function setup() {
  if (runId) {
    check(dedicated, "EXISTING_SANDBOX_REQUIRED");
    const previous = binding.parse(
      JSON.parse(readFileSync(archive + "dedicated.json", "utf8")),
    );
    check(
      new Vault(previous.master).digest(projectKey()) === previous.fingerprint,
      "TENANT_KEY_CHANGED",
    );
  }
  if (has("dedicated") || dedicated) {
    check(!has("credential") && !has("provision"), "TENANT_CONFLICT");
    const key = projectKey();
    if (has("dedicated")) {
      const { master, tenant, fingerprint } = binding.parse(read("dedicated"));
      check(
        new Vault(master).digest(key) === fingerprint,
        "TENANT_KEY_CHANGED",
      );
      return { master, tenant, key };
    }
    check(mode === "setup", "SETUP_REQUIRED");
    await verifyDocs();
    return { master: uuid(), tenant: uuid(), key };
  }
  if (has("credential")) return credentials.parse(read("credential"));
  check(mode === "setup", "SETUP_REQUIRED");
  check(!has("provision"), "PREVIOUS_PROVISION_UNKNOWN");
  await verifyDocs();
  const intent = { at: now(), id: uuid(), tenant: uuid(), master: uuid() };
  writeFileSync(root + "provision.json", JSON.stringify(intent), {
    flag: "wx",
    mode: 0o600,
  });
  const creator = new Client({
    master: intent.master,
    secret: () => "",
    permit: limiter(db),
    max: 1,
    fetch: (u, i) => {
      const headers = new Headers(i.headers);
      headers.set("Idempotency-Key", intent.id);
      return fetch(u, { ...i, headers });
    },
  });
  const issued = await creator.sandboxTenant(
    "Rescue showcase " + intent.tenant.slice(0, 8),
    true,
  );
  const result = credentials.parse({
    master: intent.master,
    tenant: intent.tenant,
    key: issued.api_key ?? issued.key,
  });
  write("credential", result);
  return result;
}
async function sync(p: Pipeline) {
  const t = p.tenant;
  const count = async () =>
    Number(
      (
        await db.query('select count(*) n from "RescueCase" where tenant=$1', [
          t,
        ])
      ).rows[0].n,
    );
  const state = has("sync")
    ? read("sync")
    : {
        tenant: t,
        passes: [],
        next: 1,
        rows: 0,
        pages: 0,
        before: await count(),
      };
  check(state.tenant === t, "SCOPE");
  for (let pages = 0; pages < 45 && state.passes.length < 2; pages++) {
    const page = await p.client.listNdrEvents({
      page: state.next,
      status: "open",
      per_page: 50,
    });
    check(page.next_page === null || page.next_page > state.next, "PAGE_CYCLE");
    await db.tx(async (c) => {
      for (const x of page.items) {
        check(!x.status || x.status === "open", "WRONG_STATUS");
        await p.ingestNdrEvent(c, x, "open");
      }
    });
    state.pages++;
    state.rows += page.items.length;
    state.next = page.next_page;
    if (!state.next) {
      const cases = await count();
      state.passes.push({
        pages: state.pages,
        rows: state.rows,
        cases,
        duplicates: state.rows - (cases - state.before),
      });
      state.before = cases;
      state.next = 1;
      state.rows = 0;
      state.pages = 0;
    }
    state.at = now();
    state.complete = state.passes.length === 2;
    write("sync", state);
    console.log(
      "Committed pages",
      state.pages,
      "pass count",
      state.passes.length,
      "rows",
      state.rows,
    );
  }
  console.log(
    state.passes,
    state.complete ? "Complete" : "Partial. Repeat sync to resume.",
  );
}
async function main() {
  if (mode === "preflight") {
    projectKey();
    const result = await db.query(
      `select current_database() as name, to_regclass('"ActionExecution"') as ledger, to_regclass('"PortalGrant"') as portal`,
    );
    check(
      result.rows[0]?.ledger && result.rows[0]?.portal,
      "MIGRATIONS_REQUIRED",
    );
    console.log(
      "Local test database, execution ledger, portal and key format checked.",
    );
    return;
  }
  check(
    ["offline", "fixture", "setup", "sync", "hooks", "portal"].includes(mode),
    "MODE",
  );
  const hosted = !offline && !fixture;
  if (hosted)
    check(process.env.ENABLE_LIVE_SANDBOX_TESTS === "true", "DISABLED");
  const hooks = fixture || mode === "hooks";
  if (hooks) check(process.env.ENABLE_EVAL_HOOKS === "true", "HOOKS_DISABLED");
  const {
    tenant: t,
    master,
    key,
  } = offline
    ? { tenant: read("../pilot-import").tenant, master: uuid(), key: "" }
    : fixture
      ? { tenant: uuid(), master: uuid(), key: uuid() }
      : await setup();
  const environment = offline
    ? "OFFLINE_PILOT"
    : fixture
      ? "FIXTURE_SHOWCASE"
      : "SANDBOX_SHOWCASE";
  if (!offline)
    await db.query(
      'insert into "Tenant"(id,credential,environment) values($1,$2,$3) on conflict do nothing',
      [t, "disabled:showcase", environment],
    );
  check(
    (
      await db.query('select id from "Tenant" where id=$1 and environment=$2', [
        t,
        environment,
      ])
    ).rowCount,
    "SCOPE",
  );
  const permit = limiter(db);
  let budget = hooks ? 145 : 80,
    drop = false;
  const fakes = new Map<string, Fake>();
  const deadline = Date.now() + 15 * 60000;
  const transport = async (u: URL, i: RequestInit) => {
    check(
      !offline &&
        u.origin === new URL(base).origin &&
        new Headers(i.headers).get("Authorization") === "Bearer " + key,
      "SCOPE",
    );
    check(--budget >= 0 && Date.now() < deadline, "BUDGET");
    let response: Response;
    if (fixture) {
      const awb = u.searchParams.get("awb") ?? u.pathname.split("/")[3];
      const f =
        fakes.get(awb) ??
        (u.pathname.includes("pincodes") ? [...fakes.values()][0] : undefined);
      if (!f) throw Error("UNKNOWN_FIXTURE");
      response = await f.fetch(u, i);
    } else response = await fetch(u, i);
    if (drop && response.ok && u.pathname.endsWith("/reattempt")) {
      drop = false;
      await response.body?.cancel();
      throw Error("ACK_LOST");
    }
    return response;
  };
  const client = new Client({
    secret: () => key,
    permit,
    master,
    fetch: transport,
  });
  const p = new Pipeline(db, t, client, master);
  if (mode === "setup") {
    const page = await client.listNdrEvents({
      page: 1,
      status: "open",
      per_page: 50,
    });
    check(page.items.length, "EMPTY_FEED");
    if (dedicated && !has("dedicated")) {
      const fingerprint = new Vault(master).digest(key);
      writeFileSync(
        root + "dedicated.json",
        JSON.stringify({ tenant: t, master, fingerprint }),
        { flag: "wx", mode: 0o600 },
      );
    }
    write("setup", {
      at: now(),
      status: "authenticated",
      pageSize: page.items.length,
    });
    console.log("Authenticated sandbox", t.slice(0, 8), page.items.length);
    return;
  }
  if (mode === "sync") return sync(p);
  if (hosted) check(has("sync") && read("sync").tenant === t, "SYNC_REQUIRED");
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin()), "LOOPBACK");
  const channels = new Channels(
    db,
    master,
    hooks,
    p,
    { policy: { prepaid: true }, timeoutMs: 120000 },
    { fetch: transport },
  );
  const api = new URL(process.env.PORTAL_API_ORIGIN || "http://127.0.0.1:3001");
  check(
    api.hostname === "127.0.0.1" && api.protocol === "http:" && api.port,
    "LOOPBACK",
  );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: hooks ? 0 : +api.port,
    idleTimeout: 180,
    fetch: app(async () => {}, { p, channels, ops: uuid(), hook: uuid() })
      .fetch,
  });
  const raw = hosted ? new Set((await events()).map((x) => x.awb)) : new Set();
  const selected = new Set<string>();
  async function select(reason: string, lang: string) {
    if (fixture) {
      const f = new Fake(),
        awb = "TEST" + fakes.size;
      f.items = [
        {
          awb,
          ndr_id: "N" + fakes.size,
          reason_code: reason,
          attempted_at: now(),
          customer: { preferred_language: lang },
          brand: "Fixture",
        },
      ];
      f.address = { city: "Delhi", pincode: "110016", line1: "1 Test" };
      fakes.set(awb, f);
      await db.tx((c) => p.ingestNdrEvent(c, f.items[0], "open"));
      return awb;
    }
    // Leave room for preflight, dispatch and independent readback in the
    // carrier's rolling 30-request window. The client still gates every call.
    const fp = new Bun.CryptoHasher("sha256", master).update(key).digest("hex");
    for (;;) {
      const { rows } = await db.query(
        `select count(*)::int used from "RateLimitReservation" r
           cross join lateral jsonb_array_elements_text(r.slots::jsonb) s
           where r.id=$1 and s.value::numeric > extract(epoch from clock_timestamp())*1000-60000`,
        [fp],
      );
      if (rows[0].used <= 10) break;
      check(Date.now() < deadline, "BUDGET");
      await Bun.sleep(2000);
    }
    const found = (
      await db.query(
        `select s.awb from "Shipment" s join "NDREvent" e on (s.tenant,s.id)=(e.tenant,e.shipment)
 left join "TimelineEvent" l on l.tenant=e.tenant and l.ref=e.id and l.source='preference'
 where s.tenant=$1 and e.category=$2 and e.status='open' and l.kind=$3
 and not exists(select 1 from "Conversation" v join "RescueCase" r on r.id=v.rescue where r.shipment=s.id)
 order by e.occurred desc,s.id limit 100`,
        [t, reason, lang === "hinglish" ? "en" : lang],
      )
    ).rows;
    for (const { awb } of found) {
      if (raw.has(awb) || selected.has(awb)) continue;
      const name =
        "reserved-" + new Bun.CryptoHasher("sha256").update(awb).digest("hex");
      // All runs share reservations, including interrupted or inconclusive attempts.
      const reservation = archive + name + ".json";
      if (existsSync(reservation)) continue;
      writeFileSync(reservation, JSON.stringify({ at: now(), reason, lang }), {
        flag: "wx",
      });
      selected.add(awb);
      return String(awb);
    }
    throw Error("NO_MATCH");
  }
  try {
    if (hooks) {
      const name = fixture ? "fixture" : "hosted";
      if (!fixture && has(name)) throw Error("ALREADY_STARTED");
      const fault = process.env.SHOWCASE_DROP_ACK === "true";
      await runMatrix({
        channels,
        url: server.url,
        key,
        select,
        fault,
        arm: () => {
          drop = true;
        },
        lost: () => !drop,
        record: (x) => write(name, { at: now(), environment, ...x }),
      });
      return;
    }
    const ops = await invite(
      db,
      t,
      "Facilitator",
      offline ? "viewer" : "operator",
    );
    const session = await portalLogin(server.url, ops, null);
    const list = await session("/ops/cases", {});
    check(list.identity.environment === environment && list.total > 0, "QUEUE");
    const detail = await session("/ops/cases/" + list.items[0].id);
    check(
      detail.timeline.some((x: { kind: string }) => x.kind === "NORMALIZED"),
      "TIMELINE",
    );
    if (offline) {
      const profile = read("../pilot-import");
      check(list.total === profile.events.rows, "COUNT");
      for (const group of ["reason", "language", "brand"]) {
        const [v, n] = Object.entries(profile.events[group])[0];
        check(
          (await session("/ops/cases", { [group]: v })).total === n,
          "FILTER",
        );
      }
      write("offline", {
        at: now(),
        queue: list.total,
        authenticated: true,
        filters: true,
        timeline: true,
      });
    }
    const links: Record<string, string> = {
      ops: await invite(db, t, "Facilitator", offline ? "viewer" : "operator"),
    };
    if (!offline) {
      const awb = await select("FUTURE_DELIVERY_REQUESTED", "en");
      const before = await client.getShipment(awb);
      check(
        before.status === "NDR" && !before.opted_out && !before.next_attempt,
        "INELIGIBLE",
      );
      const chat = await channels.web.start(awb, "web");
      links.chat = await invite(
        db,
        t,
        "Tester",
        "customer",
        chat.conversation_id,
      );
    }
    write("invitations", links);
    console.log(
      environment,
      list.total,
      "cases. Private links in data/reports/showcase/invitations.json",
    );
    if (process.argv.includes("--check")) return;
    while (true) {
      if (!offline) {
        await channels.recover();
        await remind(channels.web);
      }
      await Bun.sleep(350);
    }
  } finally {
    await server.stop(true);
  }
}
try {
  await main();
} catch (e) {
  const msg =
    e instanceof TmsError
      ? e.category
      : e instanceof Error && /^[A-Z_]+$/.test(e.message)
        ? e.message
        : (e as { code?: string }).code === "ENOTFOUND"
          ? "ENOTFOUND"
          : "UNAVAILABLE";
  if (mode === "setup" && !has("hosted"))
    write("setup", {
      at: now(),
      status:
        dedicated || has("dedicated")
          ? "dedicated tenant read blocked"
          : has("credential")
            ? "read failed"
            : has("provision")
              ? "provision unknown"
              : "blocked before POST",
      error: msg,
      networkRestricted: process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1",
    });
  console.error(mode, msg);
  process.exitCode = 1;
} finally {
  await db.end();
}
