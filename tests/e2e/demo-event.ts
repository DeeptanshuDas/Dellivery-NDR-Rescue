import { db } from "../db";
import { observe } from "../../apps/backend/src/ingestion/outcomes";
import { shipment } from "../../packages/contracts/src";
const { t, cases } = await Bun.file("data/reports/portal-demo.json").json();
const [op, i] = process.argv.slice(2);
try {
  const { awb } = cases[Number(i)];
  const s = (
    await db.query(
      `select s.id from "Shipment" s join "Tenant" t on t.id=s.tenant where s.tenant=$1 and t.environment='demo' and s.awb=$2`,
      [t, awb],
    )
  ).rows[0];
  if (!s) throw Error("SCOPE");
  if (op === "loss")
    await db.query(
      "insert into demo_faults values($1,$2,'loss') on conflict(tenant,awb) do update set mode='loss'",
      [t, awb],
    );
  else if (op === "delivered") {
    const at = (
      await db.query(
        `select clock_timestamp() as at from "ActionExecution" where tenant=$1 and shipment=$2 and kind='reattempt' and status='VERIFIED'`,
        [t, s.id],
      )
    ).rows[0]?.at;
    if (!at) throw Error("Verify a reattempt first");
    await db.tx((c) =>
      observe(
        c,
        t,
        s.id,
        shipment.parse({
          awb,
          status: "DELIVERED",
          timeline: [
            { at: at.toISOString(), event: "DELIVERED", detail: "demo" },
          ],
        }),
      ),
    );
  } else throw Error("Use loss or delivered with a demo index");
} finally {
  await db.end();
}
