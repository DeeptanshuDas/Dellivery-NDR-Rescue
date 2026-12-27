import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { type Tx, uuid, enqueue } from "./index";

export class Vault {
  constructor(private master: string) {}
  digest(value: string) {
    return createHmac("sha256", this.master).update(value).digest("hex");
  }
  private key() {
    return Buffer.from(this.digest("conversation:v1"), "hex");
  }
  seal(id: string, value: unknown) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", this.key(), iv);
    c.setAAD(Buffer.from(id));
    return (
      "v1." +
      Buffer.concat([
        iv,
        c.update(JSON.stringify(value)),
        c.final(),
        c.getAuthTag(),
      ]).toString("base64")
    );
  }
  open<T>(id: string, sealed: string): T {
    if (!sealed.startsWith("v1.")) throw Error("VERSION");
    const b = Buffer.from(sealed.slice(3), "base64"),
      d = createDecipheriv("aes-256-gcm", this.key(), b.subarray(0, 12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(b.subarray(-16));
    return JSON.parse(
      Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString(),
    );
  }
}
export interface Session {
  tenant: string;
  id: string;
  rescue: string;
  shipment: string;
  language: string;
  state: string;
  owner: string;
  assignee?: string | null;
  fence: number;
  version: number;
  revision: number;
  sequence: number;
  turns: number;
  context: string;
  channel: string;
  eligible: boolean;
  suppressed: boolean;
  category: string;
}
export async function session(c: Tx, t: string, id: string) {
  const x = (
    await c.query<Session>(
      `select v.*,r.shipment,e.category,(r.status='READY_FOR_CONVERSATION' and e.status='open') as eligible,
 exists(select 1 from "CustomerOptOut" o where o.tenant=r.tenant and o.shipment=r.shipment) as suppressed
 from "Conversation" v join "RescueCase" r on (v.tenant,v.rescue)=(r.tenant,r.id)
 join "NDREvent" e on (e.tenant,e.id)=(r.tenant,r.event)
 where v.tenant=$1 and v.id=$2 for update of v`,
      [t, id],
    )
  ).rows[0];
  if (!x) throw Error("MISSING");
  return x;
}
export async function message(
  c: Tx,
  v: Session,
  vault: Vault,
  direction: "AGENT" | "CUSTOMER" | "HUMAN",
  text: string,
  redacted: string,
  id: string = uuid(),
) {
  const external = direction === "AGENT" && v.channel === "external";
  await c.query(
    'insert into "Message"(id,tenant,conversation,direction,sequence,encrypted,redacted,language,delivery) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      id,
      v.tenant,
      v.id,
      direction,
      ++v.sequence,
      vault.seal(id, text),
      redacted,
      v.language,
      external ? "QUEUED" : "VISIBLE",
    ],
  );
  if (external) await enqueue(c, v.tenant, "outbox", id);
  if (v.channel === "web")
    await c.query("select pg_notify('rescue_messages',$1)", [id]);
  return v.sequence;
}
export async function save(c: Tx, v: Session) {
  await c.query(
    `update "Conversation" set sequence=$3,turns=$4,state=$5,language=$6,context=$7,version=$8,revision=$9,fence=$10,owner=$11,closed=case when $5 in ('CLOSED','OPTED_OUT','RESOLVED','NO_RESPONSE') then coalesce(closed,now()) end where tenant=$1 and id=$2`,
    [
      v.tenant,
      v.id,
      v.sequence,
      v.turns,
      v.state,
      v.language,
      v.context,
      v.version,
      v.revision,
      v.fence,
      v.owner,
    ],
  );
}
