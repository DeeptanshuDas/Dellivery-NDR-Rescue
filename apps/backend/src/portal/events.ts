import { runtime } from "../diagnostics";
import { streamSSE } from "hono/streaming";
import type { Context } from "hono";
import type { Database, Tx } from "database";
import { portalEvent } from "contracts";
import { authenticate } from "./session";

export async function publish(db: Database, t: string) {
  return db.tx(async (c) => {
    if (
      !(
        await c.query(
          'select 1 from "PortalChange" where tenant=$1 and version is null limit 1',
          [t],
        )
      ).rowCount
    )
      return;
    const head = (
      await c.query(
        'select publication from "Tenant" where id=$1 for no key update',
        [t],
      )
    ).rows[0].publication;
    const result = await c.query(
      `with batch as (select id,row_number() over(order by created,id) as n from "PortalChange" where tenant=$1 and version is null order by created,id limit 256)
 update "PortalChange" x set version=$2::int+b.n from batch b where x.id=b.id`,
      [t, head],
    );
    await c.query(
      'update "Tenant" set publication=publication+$2 where id=$1',
      [t, result.rowCount],
    );
  });
}
const scope = `tenant=$1 and version is not null and ($2::text is null or (conversation=$2 and topic in ('message.committed','case.changed','ownership.changed','action.changed','reminder.changed')))`;
export async function watermark(c: Tx, t: string, id: string | null) {
  return (
    (
      await c.query(
        'select id from "PortalChange" where ' +
          scope +
          " order by version desc limit 1",
        [t, id],
      )
    ).rows[0]?.id ?? null
  );
}
export async function stream(
  c: Context,
  db: Database,
  t: string,
  id: string | null,
) {
  if (!(await authenticate(c, db, t, id)))
    return c.json({ error: "ACCESS" }, 401);
  c.header("X-Accel-Buffering", "no");
  c.header("Cache-Control", "no-store, no-transform");
  return streamSSE(c, async (s) => {
    runtime.sse_active++;
    try {
      let last = c.req.header("Last-Event-ID") ?? c.req.query("cursor"),
        version = 0;
      if (last) runtime.sse_reconnects++;
      if (last)
        version =
          (
            await db.query(
              'select version from "PortalChange" where ' +
                scope +
                " and id=$3",
              [t, id, last],
            )
          ).rows[0]?.version ?? 0;
      if (!version) runtime.sse_resets++;
      if (!version) await s.writeSSE({ event: "reset", data: "{}" });
      let beat = 0;
      const deadline = Date.now() + 45000;
      while (!s.aborted && Date.now() < deadline) {
        if (!(await authenticate(c, db, t, id))) {
          await s.writeSSE({ event: "expired", data: "{}" });
          return;
        }
        await publish(db, t);
        const rows = (
          await db.query(
            'select * from "PortalChange" where ' +
              scope +
              " and version>$3 order by version limit 65",
            [t, id, version],
          )
        ).rows;
        if (
          rows.length > 64 ||
          (!id && version > 0 && rows[0] && rows[0].version !== version + 1)
        ) {
          runtime.sse_resets++;
          const latest = (
            await db.query(
              'select id,version from "PortalChange" where ' +
                scope +
                " order by version desc limit 1",
              [t, id],
            )
          ).rows[0];
          if (!latest) {
            await s.writeSSE({ event: "reset", data: "{}" });
            return;
          }
          version = latest.version;
          await s.writeSSE({ id: latest.id, event: "reset", data: "{}" });
        } else
          for (const r of rows) {
            if (last) runtime.sse_replayed++;
            runtime.sse_lag_ms = Math.max(0, Date.now() - r.created.getTime());
            version = r.version;
            const dto = portalEvent.parse({
              eventId: r.id,
              cursor: r.id,
              type: r.topic,
              aggregateId: id ?? r.aggregate,
              version,
              occurredAt: r.created.toISOString(),
              payload: {},
            });
            await s.writeSSE({ id: r.id, data: JSON.stringify(dto) });
          }
        if (Date.now() - beat > 6000) {
          beat = Date.now();
          await s.writeSSE({ event: "heartbeat", data: "{}" });
        }
        last = undefined;
        await s.sleep(350);
      }
    } finally {
      runtime.sse_active--;
    }
  });
}
