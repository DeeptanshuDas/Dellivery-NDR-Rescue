import { Pool, type PoolClient, type PoolConfig } from "pg";
import { supabaseCa as ca } from "./supabase-ca";
export type Tx = PoolClient;
export const uuid = () => crypto.randomUUID();
export class Database extends Pool {
  constructor(config: PoolConfig) {
    const url = config.connectionString && new URL(config.connectionString);
    if (url && url.hostname.endsWith(".pooler.supabase.com")) {
      // pg replaces an explicit ssl object when these URI options are present.
      for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey", "ssl"])
        url.searchParams.delete(key);
      super({
        ...config,
        connectionString: url.href,
        ssl: { ca, rejectUnauthorized: true },
      });
    } else super(config);
  }
  async tx<T>(work: (c: Tx) => Promise<T>) {
    const c = await this.connect();
    try {
      await c.query("BEGIN");
      const result = await work(c);
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
}
export async function lock(c: Tx, key: string) {
  await c.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
}
export async function enqueue(
  c: Tx,
  t: string,
  kind: string,
  ref: string,
  dedupe = kind + ref,
) {
  await c.query(
    'insert into "Job"(id,tenant,kind,ref,dedupe,priority) values($1,$2,$3,$4,$5,$6) on conflict do nothing',
    [
      uuid(),
      t,
      kind,
      ref,
      dedupe,
      ["action", "reconcile", "outbox"].includes(kind)
        ? 30
        : kind === "hook"
          ? 20
          : kind === "enrich"
            ? 0
            : 10,
    ],
  );
}
export async function recordTimelineEvent(
  c: Tx,
  t: string,
  shipment: string,
  source: string,
  kind: string,
  ref: string,
  occurred?: Date,
) {
  await c.query(
    'insert into "TimelineEvent"(id,tenant,shipment,source,kind,ref,dedupe,occurred,recorded) values($1,$2,$3,$4,$5,$6,$7,coalesce($8,clock_timestamp()),clock_timestamp()) on conflict do nothing',
    [uuid(), t, shipment, source, kind, ref, kind + ref, occurred],
  );
}
export type Job = {
  id: string;
  tenant: string;
  kind: string;
  ref: string;
  owner: string;
  generation: number;
  attempts: number;
  maximum: number;
  failures: number;
  signal?: AbortSignal;
};
export async function recoverExpiredJobs(db: Database, t: string, limit = 32) {
  return (
    await db.query(
      `with expired as (
select id from "Job" where tenant=$1 and status='RUNNING' and expires<=clock_timestamp()
order by expires,id limit $2 for update skip locked)
update "Job" j set status='RETRY_WAIT',owner=null,expires=null,available=clock_timestamp(),error='LEASE_EXPIRED'
from expired e where j.id=e.id`,
      [t, limit],
    )
  ).rowCount;
}

export async function claimDueJobs(
  db: Database,
  t: string,
  lease: number,
  capacity: number,
  action?: string,
  kinds?: string[],
) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 64)
    throw Error("CAPACITY");
  return (
    await db.query<Job>(
      `with due as (
select id from "Job" where tenant=$1 and status in ('READY','RETRY_WAIT') and available<=statement_timestamp()
and (kind not in ('hook','open','closed','enrich') or not exists(select 1 from "Tenant" where id=$1 and blocked is not null))
and (case when $6::text[] is null then kind not in ('reminder','silence','outbox') else kind=any($6) end)
and ($4::text is null or (kind in ('action','reconcile') and ref=$4))
order by priority desc,available,id limit $5 for update skip locked)
update "Job" j set status='RUNNING',owner=$2,generation=generation+1,attempts=attempts+1,
expires=clock_timestamp()+$3*interval '1 millisecond' from due where j.id=due.id returning j.*`,
      [t, uuid(), lease, action, capacity, kinds],
    )
  ).rows;
}
export async function claimJob(
  db: Database,
  t: string,
  lease: number,
  action?: string,
  kinds?: string[],
) {
  await recoverExpiredJobs(db, t);
  return (await claimDueJobs(db, t, lease, 1, action, kinds)).at(0);
}
const fence = `tenant=$1 and id=$2 and owner=$3 and generation=$4 and status='RUNNING' and expires>clock_timestamp()`;
const args = (j: Job) => [j.tenant, j.id, j.owner, j.generation];
export async function renew(db: Database, j: Job, ms: number) {
  return (
    (
      await db.query(
        `update "Job" set expires=clock_timestamp()+$5*interval '1 millisecond' where ${fence}`,
        [...args(j), ms],
      )
    ).rowCount === 1
  );
}
export async function guard(c: Tx, j: Job) {
  if (
    !(
      await c.query(
        'select id from "Job" where ' + fence + " for update",
        args(j),
      )
    ).rowCount
  )
    throw Error("LEASE_LOST");
}
export async function completeJob(c: Tx, j: Job) {
  if (
    !(
      await c.query(
        `update "Job" set status='SUCCEEDED',expires=null where ${fence}`,
        args(j),
      )
    ).rowCount
  )
    throw Error("LEASE_LOST");
}
export async function scheduleRetry(
  c: Tx,
  j: Job,
  error: string,
  ms: number,
  charge = true,
) {
  const result = await c.query(
    `update "Job" set failures=failures+$8,status=case when failures+$8>=maximum then 'DEAD' else 'RETRY_WAIT' end,error=$5,owner=null,expires=null,available=clock_timestamp()+$6*interval '1 millisecond',priority=$7
where ${fence} returning status`,
    [...args(j), error, ms, j.kind === "reconcile" ? 30 : 10, charge ? 1 : 0],
  );
  if (!result.rowCount) throw Error("LEASE_LOST");
  return result.rows[0].status as string;
}
export function backoff(n: number) {
  return Math.round(
    (0.5 + Math.random() / 2) * Math.min(60000, 1000 * 2 ** Math.min(8, n)),
  );
}
export async function failOrDeferJob(c: Tx, j: Job, error: string) {
  return scheduleRetry(c, j, error, backoff(j.failures));
}
export async function replay(db: Database, t: string, id: string) {
  return db.query(
    `update "Job" set failures=0,status='READY',available=now() where tenant=$1 and id=$2 and status='DEAD' and kind in ('hook','enrich')`,
    [t, id],
  );
}
export { limiter, windowLimit } from "./limit";
export * from "./conversations";
