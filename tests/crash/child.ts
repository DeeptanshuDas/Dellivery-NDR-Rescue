import { db } from "../db";
import { Channels } from "../../apps/backend/src/channels";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { remind } from "../../apps/backend/src/orchestration/operations";
import { Fake } from "../fake";

const [id, tenant, master, origin, point, channel] = process.argv.slice(2);
if (new URL(origin).hostname !== "127.0.0.1") throw Error("LOOPBACK");
async function barrier(name: string) {
  if (point !== name) return;
  console.log("BARRIER " + name);
  await new Promise(() => setInterval(() => {}, 1000));
}
const f = new Fake();
const channels = new Channels(
  db,
  master,
  true,
  new Pipeline(db, tenant, f.client(), master, 2000),
  { delay: 0, observation: 60 },
  {
    now: () => f.time,
    replayMs: 600000,
    fetch: async (url, init) => {
      const write = init.method === "POST";
      await barrier(write ? "marker" : "claim");
      const r = await fetch(new URL(url.pathname + url.search, origin), init);
      if (write) {
        try {
          const bytes = await r.arrayBuffer();
          await barrier("http");
          return new Response(bytes, { headers: r.headers, status: r.status });
        } catch {
          await barrier("loss");
          throw Error("DISCONNECTED");
        }
      }
      return r;
    },
  },
);
if (channel === "web") {
  await remind(channels.web);
  await barrier("reminder");
} else {
  const service = await channels.resolve(id, "eval", true);
  for (let i = 0; i < 400; i++) {
    const busy = await service.pump(id);
    const states = (
      await db.query(
        `select kind,status from "ActionExecution" where tenant=$1`,
        [service.p.tenant],
      )
    ).rows;
    if (states.some((s) => s.status === "PENDING"))
      await barrier("confirmation");
    if (states.some((s) => s.status === "VERIFIED" && s.kind === "address"))
      await barrier("address");
    if (states.some((s) => s.status === "VERIFIED" && s.kind === "reattempt"))
      await barrier("checkpoint");
    if (
      !(
        await db.query(
          `select id from "ConversationTurn" where tenant=$1 and status<>'COMPLETED'`,
          [service.p.tenant],
        )
      ).rowCount
    )
      break;
    if (!busy) await Bun.sleep(40);
  }
}
await db.end();
