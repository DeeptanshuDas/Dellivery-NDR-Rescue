import { createHash } from "node:crypto";
import { event } from "./profile-pilot";
import { load } from "../packages/evaluation/src/dataset/loader";
import type { Database } from "../packages/database/src";
import { Pipeline } from "../apps/backend/src/ingestion";
import { Client } from "../packages/tms-client/src";
import { uuid, lock } from "../packages/database/src";
import { listing } from "../apps/backend/src/portal/cases";
import { filters } from "../packages/contracts/src";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const checksum = (x: Uint8Array) =>
  createHash("sha256").update(x).digest("hex");
const count = (values: string[]) =>
  Object.fromEntries(
    Object.entries(Object.groupBy(values, (v) => v)).map(([k, v]) => [
      k,
      v!.length,
    ]),
  );
const environment = "OFFLINE_PILOT";
export async function importPilot(db: Database, verifyTwice = false) {
  const raw = await Bun.file("data/pilot/ndr_events.jsonl").bytes();
  if (!raw.length || raw.length > 16000000) throw Error("SIZE");
  const rows = new TextDecoder("utf8", { fatal: true })
    .decode(raw)
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      try {
        return event.parse(JSON.parse(line));
      } catch {
        throw Error("INVALID_ROW_" + (i + 1));
      }
    });
  const samples = await load();
  if (rows.length !== 2000 || samples.length !== 300)
    throw Error("INCOMPLETE_PILOT");
  const digest = checksum(raw);
  const duplicates = rows.length - new Set(rows.map((r) => r.ndr_id)).size;
  if (duplicates || new Set(rows.map((r) => r.awb)).size !== rows.length)
    throw Error("DUPLICATE_SOURCE");
  const t = await db.tx(async (c) => {
    await lock(c, environment);
    const credential = "disabled:" + digest;
    const found = (
      await c.query(
        'select id from "Tenant" where environment=$1 and credential=$2',
        [environment, credential],
      )
    ).rows[0];
    if (found) return String(found.id);
    const id = uuid();
    await c.query(
      'insert into "Tenant"(id,credential,environment) values($1,$2,$3)',
      [id, credential, environment],
    );
    return id;
  });
  const deny = (): never => {
    throw Error("OFFLINE");
  };
  const p = new Pipeline(
    db,
    t,
    new Client({ secret: deny, master: t, permit: deny, fetch: deny }),
    t,
  );
  const totals = async () =>
    (
      await db.query(
        `select (select count(*)::int from "RescueCase" where tenant=$1) cases,(select count(*)::int from "TimelineEvent" where tenant=$1 and kind='NORMALIZED') normalized,(select count(*)::int from "Job" where tenant=$1) jobs,(select count(*)::int from "ActionExecution" where tenant=$1) actions`,
        [t],
      )
    ).rows[0];
  const before = await totals();
  if (
    !verifyTwice &&
    before.cases === rows.length &&
    before.normalized === rows.length &&
    before.jobs === 0 &&
    before.actions === 0
  )
    return { cases: before.cases, conversations: samples.length };
  const passes = [];
  for (let pass = 0; pass < (verifyTwice ? 2 : 1); pass++) {
    await db.tx(async (c) => {
      await lock(c, t);
      for (const row of rows) await p.ingestNdrEvent(c, row, "open");
      // Remove only uncommitted enrichment requests for this disabled tenant.
      await c.query(
        `delete from "Job" where tenant=$1 and kind='enrich' and status='READY'`,
        [t],
      );
    });
    const current = await totals();
    assert.deepEqual(current, {
      cases: rows.length,
      normalized: rows.length,
      jobs: 0,
      actions: 0,
    });
    passes.push(current);
    console.log({ pass: pass + 1, ...current });
  }
  const reason = count(rows.map((x) => x.reason_code)),
    language = count(
      rows.map((x) => x.customer.preferred_language ?? "unknown"),
    ),
    brand = count(rows.map((x) => x.brand));
  const who = {
    role: "viewer" as const,
    environment,
    actor: "audit",
    tenant: t.slice(0, 8),
    conversation: null,
  };
  for (const [key, group] of Object.entries({ reason, language, brand })) {
    for (const [value, n] of Object.entries(group)) {
      const result = await db.tx((c) =>
        listing(c, t, filters.parse({ [key]: value }), who),
      );
      assert.equal(result.total, n);
      assert.equal(result.metrics.eligible, 0);
      assert(
        result.items.every(
          (r) =>
            r[key as "brand" | "reason" | "language"] === value &&
            !rows.some((x) => x.awb === r.awb),
        ),
      );
    }
  }
  const report = {
    at: new Date().toISOString(),
    environment,
    events: {
      sha256: digest,
      rows: rows.length,
      duplicates,
      rejected: 0,
      uniqueAwbs: rows.length,
      reason,
      language,
      brand,
      payment: count(rows.map((x) => x.payment_mode)),
    },
    conversations: {
      sha256: checksum(
        await Bun.file("data/pilot/sample_conversations.jsonl").bytes(),
      ),
      rows: samples.length,
      turns: samples.reduce((n, x) => n + x.customer_turns.length, 0),
      reason: count(samples.map((x) => x.reason_code)),
      language: count(samples.map((x) => x.language)),
      action: count(samples.map((x) => x.gold.action)),
      silent: samples.filter((x) => !x.customer_turns.length).length,
      invalidPins: samples.filter((x) => x.gold.must_reject_pincode).length,
    },
    before,
    passes,
    filtersVerified: true,
  };
  if (!verifyTwice)
    return { cases: passes[0].cases, conversations: samples.length };
  mkdirSync("data/reports", { recursive: true });
  await Bun.write(
    "data/reports/" +
      (verifyTwice && process.argv.includes("--audit")
        ? "readiness-import"
        : "pilot-import") +
      ".json",
    JSON.stringify({ ...report, tenant: t }, null, 2),
  );
  console.log("Validated all queue filters", report.conversations);
  return { cases: passes[0].cases, conversations: samples.length };
}
if (import.meta.main) {
  const { db } = await import("../tests/db");
  try {
    if (
      process.argv
        .slice(2)
        .filter((v) => v !== "--" && v !== "--audit")
        .join(" ") !== "--mode offline"
    )
      throw Error("OFFLINE_ONLY");
    await importPilot(db, true);
  } finally {
    await db.end();
  }
}
