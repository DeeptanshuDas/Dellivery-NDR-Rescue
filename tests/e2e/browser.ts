import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
const url = new URL(process.env.DATABASE_URL!);
if (url.hostname !== "127.0.0.1" || !/^\/\w+_test$/.test(url.pathname))
  throw Error("TEST_DB");
export const db = new Pool({
  connectionString: url.href,
  allowExitOnIdle: true,
});
export const { t, cases } = JSON.parse(
  readFileSync("data/reports/portal-demo.json", "utf8"),
);
export const origin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3000";
export async function link(
  i: number,
  role = "customer",
  actor = "Asha",
  minutes = 10,
) {
  const x = cases[i],
    token = randomBytes(32).toString("hex");
  const scoped = role === "customer";
  const r = await db.query(
    `insert into "PortalGrant"(id,tenant,role,actor,conversation,purpose,expires) select $1,id,$3,$4,$5,'invite',now()+$6*interval '1 minute' from "Tenant" where id=$2 and environment='demo'`,
    [
      createHash("sha256").update(token).digest("hex"),
      t,
      role,
      actor,
      scoped ? x.id : null,
      minutes,
    ],
  );
  if (!r.rowCount) throw Error("DEMO");
  return (
    origin +
    (scoped ? "/chat/" + x.id : i < 0 ? "/ops" : "/ops/cases/" + x.caseId) +
    "#invite=" +
    token
  );
}
