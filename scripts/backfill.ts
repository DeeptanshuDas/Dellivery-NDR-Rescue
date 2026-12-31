import { Database } from "../packages/database/src";
import { migrationUrl } from "../packages/database/src/connection";
const db = new Database({ connectionString: migrationUrl() });
try {
  await db.tx(async (c) => {
    await c.query(
      await Bun.file(new URL("./portal-events.sql", import.meta.url)).text(),
    );
    // The pre-upgrade ledger never recorded a dispatch timestamp. Never replay these.
    await c.query(`update "ActionExecution" set status='NEEDS_REVIEW', reason='LEGACY'
where deadline is null and (status in ('UNKNOWN','IN_FLIGHT','VERIFY_PENDING') or
(status='PENDING' and (attempts>0 or payload='' or key='' or digest='')))`);
    await c.query(`update "Job" j set status='DEAD',error='LEGACY',expires=null from "ActionExecution" a
where (j.tenant,j.ref)=(a.tenant,a.id) and j.kind='action' and a.reason='LEGACY' and j.status in ('READY','RETRY_WAIT','RUNNING')`);
    await c.query(
      `update "ActionExecution" set deadline=now()+interval '10 minutes' where status='PENDING' and deadline is null`,
    );
    await c.query(`insert into "Reminder"(id,tenant,conversation,initial,due,status,sent)
select j.id,j.tenant,j.ref,m.id,j.available,case when r.id is not null then 'SENT' when j.status in ('READY','RETRY_WAIT','RUNNING') then 'PENDING' else 'CANCELLED' end,r.created
from "Job" j join "Message" m on (m.tenant,m.conversation)=(j.tenant,j.ref) and m.sequence=1
left join "Message" r on (r.tenant,r.conversation)=(m.tenant,m.conversation) and r.redacted='REMINDER'
where j.kind='reminder' and j.dedupe='reminder'||j.ref on conflict do nothing`);
    await c.query(`with ranked as (select id,reason,row_number() over(partition by tenant,conversation,reason order by fence desc) n from "Escalation" where status in ('OPEN','CLAIMED'))
update "Escalation" e set active=case when n=1 then ranked.reason end,status=case when n>1 then 'SUPERSEDED' else e.status end from ranked where e.id=ranked.id and e.active is null`);
  });
} finally {
  await db.end();
}
