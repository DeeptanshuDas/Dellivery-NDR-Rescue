import { expect, test } from "bun:test";
import { db, tenant } from "../db";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { Fake } from "../fake";
import { Vault, session } from "../../packages/database/src/conversations";
test("session tenant constraints, revision collision and authenticated encryption", async () => {
  const a = await tenant(),
    b = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, a, f.client(), "m");
  await db.tx((c) => p.ingestNdrEvent(c, f.items[0], "open"));
  const rescue = (
    await db.query('select id from "RescueCase" where tenant=$1', [a])
  ).rows[0].id;
  const id = crypto.randomUUID(),
    insert = (t: string) =>
      db.query(
        `insert into "Conversation"(id,tenant,rescue,channel,language,state,context,expires) values($1,$2,$3,'eval','en','CONTACTED','',now())`,
        [id, t, rescue],
      );
  await expect(insert(b)).rejects.toMatchObject({ code: "23503" });
  await insert(a);
  await expect(db.tx((c) => session(c, b, id))).rejects.toThrow("MISSING");
  const plan = () =>
    db.query(
      `insert into "ResolutionPlan"(id,tenant,conversation,revision,status,payload,digest,fence) values($1,$2,$3,1,'DRAFT','','',0)`,
      [crypto.randomUUID(), a, id],
    );
  await plan();
  await expect(plan()).rejects.toMatchObject({ code: "23505" });
  const vault = new Vault("key"),
    sealed = vault.seal(id, "CANARY");
  expect(sealed).not.toContain("CANARY");
  expect(() => vault.open(b, sealed)).toThrow();
});
