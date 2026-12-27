import { createRuntime } from "../apps/backend/src/runtime";
import { importPilot } from "./pilot-import";
import { TmsError } from "../packages/tms-client/src";
import { dates } from "../packages/agent/src";
import { existsSync } from "node:fs";

async function main() {
  const { db, env, p, initializeTenant } = createRuntime();
  const pilotOnly = process.argv.includes("--pilot-only"),
    syncOnly = process.argv.includes("--sync-only");
  try {
    if (!pilotOnly && !env.ENABLE_LIVE_SANDBOX_TESTS)
      throw Error("LIVE_DISABLED");
    await initializeTenant();
    const schema = await db.query(
      `select to_regclass('"PortalGrant"') portal,to_regclass('"ActionExecution"') ledger,blocked from "Tenant" where id=$1 and environment='operational'`,
      [p.tenant],
    );
    if (!schema.rows[0]?.portal || !schema.rows[0].ledger)
      throw Error("SCHEMA_OR_TENANT");
    if (!syncOnly) {
      if (
        !["client_brief.md", "kickoff_transcript.md"].every((x) =>
          existsSync("data/pilot/" + x),
        )
      )
        throw Error("PILOT_DOCUMENTS");
      console.log({ source: "OFFLINE_PILOT", ...(await importPilot(db)) });
    }
    if (pilotOnly) return;
    if (schema.rows[0].blocked) throw Error("BLOCKED_TENANT");
    await p.client.listNdrEvents({ status: "open", page: 1, per_page: 1 });
    const run = await p.syncOpenNdrs();
    const deadline = Date.now() + 300000;
    for (;;) {
      const state = (
        await db.query(
          'select status,pages,total from "SyncRun" where tenant=$1 and id=$2',
          [p.tenant, run],
        )
      ).rows[0];
      if (state.status === "SUCCEEDED") {
        console.log({ source: "SANDBOX", ...state });
        break;
      }
      if (state.status === "FAILED" || Date.now() > deadline)
        throw Error("SYNC_INCOMPLETE");
      if (!(await p.work(undefined, undefined, ["open"])))
        await Bun.sleep(1000);
    }
    const candidates = await db.query(
      `select r.id,e.category,s.awb,e.source from "RescueCase" r join "Shipment" s on (r.tenant,r.shipment)=(s.tenant,s.id)
 join "NDREvent" e on (r.tenant,r.event)=(e.tenant,e.id)
 where r.tenant=$1 and e.status='open' and r.status in ('QUEUED','READY_FOR_CONVERSATION')
 and not exists(select 1 from "Conversation" where tenant=$1 and rescue=r.id)
 and not exists(select 1 from "CustomerOptOut" where tenant=$1 and shipment=r.shipment)
 order by (e.category='FUTURE_DELIVERY_REQUESTED') desc,e.occurred desc limit 12`,
      [p.tenant],
    );
    let available = 0;
    for (const row of candidates.rows) {
      const open = await p.client.listNdrEvents({
        status: "open",
        awb: row.awb,
        page: 1,
        per_page: 50,
      });
      if (
        open.items.length !== 1 ||
        open.items[0]?.ndr_id !== row.source ||
        open.next_page
      )
        continue;
      const current = await p.client.getShipment(row.awb);
      if (current.status !== "NDR" || current.opted_out || current.next_attempt)
        continue;
      console.log({
        case: "/ops/cases/" + row.id,
        reason: row.category,
        masked: "****" + row.awb.slice(-4),
        days: dates(Date.now()).slice(0, 3),
      });
      if (++available >= 3) break;
    }
    if (!available) throw Error("NO_ELIGIBLE_SHIPMENT");
  } finally {
    await db.end();
  }
}
main().catch((error) => {
  const reason =
    error instanceof TmsError
      ? error.category
      : error instanceof Error &&
          /^(Invalid environment configuration|[A-Z_]+$)/.test(error.message)
        ? error.message
        : "DATABASE_OR_DATASET";
  console.error({ status: "BLOCKED", reason });
  process.exitCode = 1;
});
