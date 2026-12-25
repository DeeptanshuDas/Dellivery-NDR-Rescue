// Deliberately library-only. There is no user-selected AWB or automatic live test.
import { config } from "../apps/backend/src/config";
import { Database, limiter, uuid } from "../packages/database/src";
import { Client } from "../packages/tms-client/src";
import { Pipeline } from "../apps/backend/src/ingestion";
import { Executor } from "../apps/backend/src/execution";
import { validate, type Action } from "../packages/contracts/src";
export async function enqueueDisposableTest(
  approval: "CREATE_FRESH_SANDBOX_NDR_AND_REATTEMPT",
  input: Extract<Action, { kind: "reattempt" }>,
) {
  const env = config();
  if (
    !env.ENABLE_LIVE_SANDBOX_TESTS ||
    approval !== "CREATE_FRESH_SANDBOX_NDR_AND_REATTEMPT" ||
    input.kind !== "reattempt" ||
    input.body.note !== "synthetic"
  )
    throw Error("DISABLED");
  const action = validate(input, Date.now());
  const db = new Database({ connectionString: env.DATABASE_URL });
  try {
    const t = env.TENANT_ID;
    if (
      !(
        await db.query(
          'select id from "Tenant" where id=$1 and credential=$2',
          [t, "env:TMS_API_KEY"],
        )
      ).rowCount
    )
      throw Error("CONFIG");
    const client = new Client({
      secret: () => env.TMS_API_KEY,
      master: env.MASTER_KEY,
      permit: limiter(db, env.TMS_RATE_LIMIT_PER_MINUTE),
      timeout: env.TMS_REQUEST_TIMEOUT_MS,
      max: env.TMS_MAX_ATTEMPTS,
    });
    const p = new Pipeline(db, t, client, env.MASTER_KEY);
    const operation = uuid(),
      authorization = uuid();
    const fixture = await client.sandboxNdr(
      {
        customer_name: "Synthetic Test",
        reason_code: "FUTURE_DELIVERY_REQUESTED",
        language: "en",
      },
      true,
    );
    const x = await p.matches(fixture.awb, fixture.ndr_id, "open");
    if (!x || x.reason_code !== "FUTURE_DELIVERY_REQUESTED")
      throw Error("UNVERIFIED");
    const shipment = await db.tx(async (c) => {
      if (
        (
          await c.query(
            'select id from "Shipment" where tenant=$1 and awb=$2',
            [t, x.awb],
          )
        ).rowCount
      )
        throw Error("PREEXISTING");
      const event = await p.ingestNdrEvent(c, x, "open");
      return String(
        (
          await c.query(
            'select shipment from "NDREvent" where tenant=$1 and id=$2',
            [t, event],
          )
        ).rows[0].shipment,
      );
    });
    const e = new Executor(
      p,
      env.MASTER_KEY,
      async (op) =>
        op.tenant === t &&
        op.shipment === shipment &&
        op.operation === operation &&
        op.authorization === authorization &&
        JSON.stringify(action) === JSON.stringify(op.input),
    );
    return await e.createAuthorizedAction({
      tenant: t,
      shipment,
      operation,
      revision: 1,
      authorization,
      input: action,
    });
  } finally {
    await db.end();
  }
}
