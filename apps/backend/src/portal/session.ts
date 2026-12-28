import { createHash, randomBytes } from "node:crypto";
import type { Database, Tx } from "database";
import { identity, type Identity } from "contracts";
import { getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { webOrigin } from "../config";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("hex");
export const origin = () => webOrigin() || "http://127.0.0.1:3000";
export async function invite(
  db: Database,
  t: string,
  actor: string,
  role: Identity["role"],
  conversation: string | null = null,
  minutes = 15,
) {
  if ((role === "customer") !== !!conversation) throw Error("SCOPE");
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)
    throw Error("INVALID");
  const token = random();
  const { rowCount } = await db.query(
    `insert into "PortalGrant"(id,tenant,actor,role,conversation,purpose,expires)
 select $1,$2,$3,$4,$5,'invite',clock_timestamp()+$6*interval '1 minute'
 where $5::text is null or exists(select 1 from "Conversation" where tenant=$2 and id=$5 and channel='web' and expires>now())`,
    [digest(token), t, actor, role, conversation, minutes],
  );
  if (!rowCount) throw Error("SCOPE");
  return (
    origin() +
    (conversation ? "/chat/" + conversation : "/ops") +
    "#invite=" +
    token
  );
}
export async function exchange(
  c: Context,
  db: Database,
  t: string,
  token: string,
  scope: string | null,
) {
  const raw = random();
  const ok = await db.tx(async (tx) => {
    const grant = (
      await tx.query(
        `update "PortalGrant" set revoked=clock_timestamp() where tenant=$1 and id=$2 and purpose='invite' and revoked is null and expires>clock_timestamp() and conversation is not distinct from $3 returning *`,
        [t, digest(token), scope],
      )
    ).rows[0];
    if (!grant) return false;
    await tx.query(
      `insert into "PortalGrant"(id,tenant,actor,role,conversation,purpose,expires) values($1,$2,$3,$4,$5,'session',now()+interval '2 hours')`,
      [digest(raw), t, grant.actor, grant.role, scope],
    );
    return true;
  });
  if (!ok) return c.json({ error: "ACCESS" }, 401);
  setCookie(c, scope ? "rescue_chat" : "rescue_ops", raw, {
    httpOnly: true,
    sameSite: "Strict",
    path: "/api/portal",
    secure: origin().startsWith("https:"),
    maxAge: 7200,
  });
  return c.json({ accepted: true });
}
export async function authenticate(
  c: Context,
  db: Database | Tx,
  t: string,
  scope: string | null,
) {
  const raw = getCookie(c, scope ? "rescue_chat" : "rescue_ops");
  if (!raw) return;
  const row = (
    await db.query(
      `select g.seen,g.actor,g.role,g.conversation,t.environment,left(t.id,8) tenant from "PortalGrant" g join "Tenant" t on t.id=g.tenant where g.id=$1 and g.tenant=$2 and g.purpose='session' and g.revoked is null and g.expires>clock_timestamp() and g.conversation is not distinct from $3 and (g.conversation is null and g.role<>'customer' or g.role='customer' and exists(select 1 from "Conversation" v where v.tenant=g.tenant and v.id=g.conversation and v.channel='web' and v.expires>now()))`,
      [digest(raw), t, scope],
    )
  ).rows[0];
  if (row) {
    if (!scope && Date.now() - row.seen.getTime() > 30000)
      await db.query(
        'update "PortalGrant" set seen=now() where tenant=$1 and id=$2',
        [t, digest(raw)],
      );
    return identity.parse(row);
  }
}
