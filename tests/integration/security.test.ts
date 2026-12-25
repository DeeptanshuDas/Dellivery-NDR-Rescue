import { test, expect } from "bun:test";
import { db, tenant } from "../db";
import { Fake } from "../fake";
import { Pipeline } from "../../apps/backend/src/ingestion";
import { metrics } from "../../apps/backend/src/metrics";
test("untrusted event never becomes eligible and is quarantined", async () => {
  const t = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), "test");
  await p.receiveWebhook({
    type: "ndr.created",
    data: { ndr_id: "wrong", awb: "A0" },
  });
  for (let i = 0; i < 5; i++) {
    await db.query('update "Job" set available=now() where tenant=$1', [t]);
    await p.work();
  }
  const m = await metrics(db, t);
  expect(Number(m.dead_jobs)).toBe(1);
  expect(Number(m.ndr_quarantined)).toBe(1);
  expect(Number(m.ndr_unique)).toBe(0);
  expect(f.calls.every((x) => !x.key)).toBe(true);
});
test("partial scan commits only valid pages and resumes from page one", async () => {
  const t = await tenant(),
    f = new Fake(),
    p = new Pipeline(db, t, f.client(), "test", 60000, 1);
  f.items.push({ ...f.items[0], ndr_id: "another" });
  f.faults = [200, "bad"];
  await p.syncOpenNdrs();
  await p.work();
  expect(Number((await metrics(db, t)).ndr_unique)).toBe(1);
  await db.query(
    `update "Job" set available=now() where tenant=$1 and kind='open'`,
    [t],
  );
  await p.work();
  expect(Number((await metrics(db, t)).ndr_unique)).toBe(2);
});
