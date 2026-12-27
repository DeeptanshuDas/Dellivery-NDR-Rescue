import { z } from "zod";
import { Database, limiter } from "../packages/database/src";
import { config } from "../apps/backend/src/config";
import { invite } from "../apps/backend/src/portal/session";
import { role } from "../packages/contracts/src/portal";
import { Client } from "../packages/tms-client/src";
import { observe } from "../apps/backend/src/ingestion/outcomes";

const env = config();
const db = new Database({ connectionString: env.DATABASE_URL });
const t = env.TENANT_ID;
const [op, arg, actor, conversation] = process.argv.slice(2);
try {
  if (
    !(
      await db.query(
        `select 1 from "Tenant" where id=$1 and credential='env:TMS_API_KEY' and environment='operational'`,
        [t],
      )
    ).rowCount
  )
    throw Error("TENANT");
  if (op === "invite") {
    const identity = role.parse(arg);
    const name = z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,48}$/)
      .parse(actor);
    const scope = conversation ? z.uuid().parse(conversation) : null;
    if (!process.env.WEB_ORIGIN) throw Error("WEB_ORIGIN");
    const url = new URL(process.env.WEB_ORIGIN);
    if (
      url.origin !== process.env.WEB_ORIGIN ||
      (url.protocol !== "https:" && url.hostname !== "127.0.0.1")
    )
      throw Error("WEB_ORIGIN");
    const link = await invite(db, t, name, identity, scope);
    // stdout is reserved for a private pipe to the provisioning process.
    process.stdout.write(link);
  } else if (op === "observe") {
    const id = z.uuid().parse(arg);
    const s = (
      await db.query(
        `select s.id,s.awb from "RescueCase" r join "Shipment" s on (r.tenant,r.shipment)=(s.tenant,s.id) where r.tenant=$1 and r.id=$2`,
        [t, id],
      )
    ).rows[0];
    if (!s) throw Error("SCOPE");
    const client = new Client({
      master: env.MASTER_KEY,
      secret: () => env.TMS_API_KEY,
      permit: limiter(db, env.TMS_RATE_LIMIT_PER_MINUTE),
      max: env.TMS_MAX_ATTEMPTS,
      timeout: env.TMS_REQUEST_TIMEOUT_MS,
    });
    const snapshot = await client.getShipment(s.awb);
    await db.tx((c) => observe(c, t, s.id, snapshot));
    console.log("Shipment timeline checked.");
  } else throw Error("COMMAND");
} catch {
  console.error(
    "Portal command failed. Check identity, scope, origin and provider availability.",
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
