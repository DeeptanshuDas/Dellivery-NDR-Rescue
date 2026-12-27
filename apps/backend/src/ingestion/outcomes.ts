import { z } from "zod";
import { uuid, type Tx } from "database";
import type { Snapshot } from "contracts";

const kind = z.enum(["DELIVERED", "RETURNED", "REATTEMPT_FAILED"]);
// A shipment status snapshot has no event timestamp. Never invent one from the poll time.
export async function observe(
  c: Tx,
  t: string,
  shipment: string,
  snapshot: Snapshot,
) {
  for (const item of snapshot.timeline) {
    if (!("at" in item)) continue;
    const result = kind.safeParse(item.event.toUpperCase());
    if (!result.success) continue;
    await c.query(
      `insert into "Outcome"(id,tenant,shipment,kind,occurred)
 select $1,$2,$3,$4,$5::timestamptz where $5::timestamptz<=clock_timestamp()
 and exists(select 1 from "Shipment" where tenant=$2 and id=$3 and awb=$6)
 on conflict do nothing`,
      [uuid(), t, shipment, result.data, item.at, snapshot.awb],
    );
  }
}
