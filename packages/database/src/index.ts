import { Pool, type PoolClient } from "pg";
export type Tx = PoolClient;
export const uuid = () => crypto.randomUUID();
export class Database extends Pool {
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
    'insert into "Job"(id,tenant,kind,ref,dedupe) values($1,$2,$3,$4,$5) on conflict do nothing',
    [uuid(), t, kind, ref, dedupe],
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
    'insert into "TimelineEvent"(id,tenant,shipment,source,kind,ref,dedupe,occurred) values($1,$2,$3,$4,$5,$6,$7,coalesce($8,now())) on conflict do nothing',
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
};
// Expired RUNNING rows are recovered directly by the same atomic claim.
export async function claimJob(db: Database, t: string, lease: number) {
  return (
    await db.query<Job>(
      `update "Job" set status='RUNNING',owner=$2,generation=generation+1,attempts=attempts+1,expires=clock_timestamp()+$3*interval '1 millisecond'
where id=(select id from "Job" where tenant=$1 and ((status in ('READY','RETRY_WAIT') and available<=now()) or (status='RUNNING' and expires<=now())) order by case when kind='action' then 0 when kind='hook' then 1 when kind in ('open','closed') then 2 else 3 end,available,id limit 1 for update skip locked) returning *`,
      [t, uuid(), lease],
    )
  ).rows.at(0);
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
export async function failOrDeferJob(c: Tx, j: Job, error: string) {
  await guard(c, j);
  await c.query(
    `update "Job" set status=$5,error=$6,expires=null,available=now()+$7*interval '1 second' where ${fence}`,
    [
      ...args(j),
      j.attempts >= 5 ? "DEAD" : "RETRY_WAIT",
      error,
      2 ** Math.min(j.attempts, 8),
    ],
  );
}
export async function replay(db: Database, t: string, id: string) {
  return db.query(
    `update "Job" set attempts=0,status='READY',available=now() where tenant=$1 and id=$2 and status='DEAD' and kind in ('hook','enrich')`,
    [t, id],
  );
}
export { limiter } from "./limit";
