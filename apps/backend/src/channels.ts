import { Vault, limiter, type Database } from "database";
import { Client } from "tms-client";
import { Pipeline } from "./ingestion/ingestion";
import { Conversations, type Settings } from "./orchestration/conversation";

export type Channel = "web" | "eval";
export class Channels {
  private vault: Vault;
  readonly web: Conversations;
  constructor(
    private db: Database,
    private master: string,
    readonly enabled: boolean,
    web: Pipeline,
    private settings: Settings = {},
    private transport: Partial<
      Pick<
        ConstructorParameters<typeof Client>[0],
        "fetch" | "replayMs" | "signal" | "max" | "timeout" | "now" | "log"
      >
    > = {},
    private rate = 30,
  ) {
    this.web = new Conversations(web, master, settings);
    this.vault = new Vault(master);
  }
  evaluationTenant(key: string) {
    const h = this.vault.digest("eval:" + key);
    return [
      h.slice(0, 8),
      h.slice(8, 12),
      "4" + h.slice(13, 16),
      "a" + h.slice(17, 20),
      h.slice(20, 32),
    ].join("-");
  }
  private engine(key: string) {
    const t = this.evaluationTenant(key);
    const client = new Client({
      ...this.transport,
      master: this.master,
      secret: () => key,
      permit: limiter(this.db, this.rate),
    });
    return new Conversations(
      new Pipeline(this.db, t, client, this.master, this.web.p.lease),
      this.master,
      this.settings,
    );
  }
  async start(awb: string, key: string) {
    if (!this.enabled) throw Error("MISSING");
    const service = this.engine(key),
      t = service.p.tenant;
    // A local credential binding only. Never provision a remote tenant from this route.
    return service.start(awb, "eval", async (c) => {
      const credential = (
        await c.query(
          `insert into "Tenant"(id,credential,environment) values($1,$2,'evaluation') on conflict(id) do update set credential="Tenant".credential returning credential`,
          [t, this.vault.seal(t, key)],
        )
      ).rows[0].credential;
      if (this.vault.open(t, credential) !== key) throw Error("SCOPE");
    });
  }
  async resolve(id: string, channel: Channel, recover = false) {
    if (!this.enabled && channel === "eval") throw Error("MISSING");
    const row = (
      await this.db.query(
        `select t.id,t.credential from "Conversation" v join "Tenant" t on v.tenant=t.id where v.id=$1 and v.channel=$2 and ($3 or v.expires>now())`,
        [id, channel, recover],
      )
    ).rows[0];
    if (!row) throw Error("MISSING");
    if (channel !== "eval") {
      if (row.id !== this.web.p.tenant) throw Error("MISSING");
      return this.web;
    }
    const key = this.vault.open<string>(row.id, row.credential);
    if (row.id !== this.evaluationTenant(key)) throw Error("SCOPE");
    return this.engine(key);
  }
  async recover(limit = 20) {
    const rows = (
      await this.db.query(
        `select v.id,v.channel from "ConversationTurn" t join "Conversation" v on (t.tenant,t.conversation)=(v.tenant,v.id) where t.status in ('RECEIVED','WAITING_EXECUTION','PROCESSING') and (t.lease is null or t.lease<=now()) and (v.tenant=$1 or ($2 and v.channel='eval')) and not exists (select 1 from "ResolutionPlan" p join "ResolutionStep" s on (s.tenant,s.plan)=(p.tenant,p.id) join "Job" j on (j.tenant,j.ref)=(s.tenant,s.execution) where p.tenant=t.tenant and p.evidence=t.id and (j.status='RUNNING' and j.expires>now() or j.status='RETRY_WAIT' and j.available>now())) order by t.created,t.id limit $3`,
        [this.web.p.tenant, this.enabled, limit],
      )
    ).rows;
    await Promise.allSettled(
      rows.map(async (row) =>
        (await this.resolve(row.id, row.channel, true)).pump(row.id),
      ),
    );
  }
}
