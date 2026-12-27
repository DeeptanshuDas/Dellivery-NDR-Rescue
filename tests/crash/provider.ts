import { db } from "../db";
import { events } from "../fake";

// Independent test-only provider ledger and HTTP attempt counter. All messages are synthetic.
export async function provider(mode: string, credential: string) {
  const scope = crypto.randomUUID();
  await db.query(`create table if not exists fake_effects(scope text,k text,kind text,body text,primary key(scope,k));
 create table if not exists fake_posts(scope text,k text,kind text,body text)`);
  const effects = async () =>
    (
      await db.query(
        "select * from fake_effects where scope=$1 order by kind",
        [scope],
      )
    ).rows;
  const posts = async () =>
    (await db.query("select * from fake_posts where scope=$1", [scope])).rows;
  let hidden = mode === "delay" ? 1 : 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    error() {
      return new Response(null, { status: 500 });
    },
    async fetch(req) {
      if (req.headers.get("Authorization") !== "Bearer " + credential)
        return new Response(null, { status: 401 });
      const path = new URL(req.url).pathname;
      if (path.endsWith("/ndr"))
        return Response.json({
          items: [
            {
              ...events(1)[0],
              reason_code:
                mode === "address"
                  ? "ADDRESS_ISSUE"
                  : "FUTURE_DELIVERY_REQUESTED",
            },
          ],
          next_page: null,
        });
      if (path.includes("/pincodes/"))
        return Response.json({ serviceable: true });
      if (req.method === "POST") {
        const k = req.headers.get("Idempotency-Key"),
          kind = path.split("/").at(-1),
          body = await req.text();
        const args = [scope, k, kind, body];
        await db.query("insert into fake_posts values($1,$2,$3,$4)", args);
        if (mode === "transient" && (await posts()).length === 1)
          return new Response(null, { status: 503 });
        const inserted = await db.query(
          "insert into fake_effects values($1,$2,$3,$4) on conflict do nothing",
          args,
        );
        if (
          !inserted.rowCount &&
          (await effects()).some(
            (e) => e.k === k && (e.kind !== kind || e.body !== body),
          )
        )
          return new Response(null, { status: 409 });
        if (mode === "loss" || mode === "delay" || mode === "replay") {
          // Truncate a successful HTTP body after the provider commit.
          return new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(new TextEncoder().encode("{"));
                setTimeout(() => c.error(Error("drop")), 100);
              },
            }),
            {
              headers: {
                "Content-Type": "application/json",
                "Content-Length": "256",
              },
            },
          );
        }
        return Response.json({ ok: true });
      }
      let rows = await effects();
      if (rows.length && hidden-- > 0) rows = [];
      const get = (kind: string) =>
        JSON.parse(rows.find((e) => e.kind === kind)?.body ?? "null");
      return Response.json({
        awb: "A0",
        status: get("reattempt") ? "REATTEMPT_SCHEDULED" : "NDR",
        next_attempt: get("reattempt"),
        address: get("address") ?? undefined,
        timeline: rows.map((e) => ({
          event:
            e.kind === "address" ? "ADDRESS_UPDATED" : "REATTEMPT_SCHEDULED",
          detail:
            e.kind === "address"
              ? "changed"
              : get("reattempt").date +
                " " +
                get("reattempt").slot +
                ": " +
                get("reattempt").note,
          at: "2026-12-24T14:01:02Z",
        })),
      });
    },
  });
  return { server, effects, posts };
}
