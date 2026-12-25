import { expect, test } from "bun:test";
import { Fake, events } from "../fake";
import { retryAfter } from "../../packages/tms-client/src";
import { limiter } from "../../packages/database/src/limit";
import { db } from "../db";
test("atomic rolling reservations and cooldown across instances", async () => {
  let now = 0;
  const id = crypto.randomUUID(),
    a = limiter(db, 30, () => now),
    b = limiter(db, 30, () => now);
  const result = await Promise.all(
    Array.from({ length: 31 }, (_, i) => (i % 2 ? a : b)(id)),
  );
  expect(result.filter((x) => x === 60000)).toHaveLength(1);
  expect(await b(id + "other")).toBe(0);
  now = 59999;
  expect(await a(id)).toBe(1);
  now++;
  expect(await b(id)).toBe(0);
  await a(id, 5000);
  expect(await b(id)).toBe(5000);
  expect(retryAfter(new Date(90000).toUTCString(), now)).toBe(30000);
});
test("safe retry, limits, failures, redaction", async () => {
  const f = new Fake(),
    c = f.client();
  f.faults = [429, 500];
  await c.getShipment("CANARY");
  expect(f.calls[1].time - f.calls[0].time).toBeGreaterThanOrEqual(2000);
  for (const status of [400, 401, 403, 404, 422, 409]) {
    f.faults = [status];
    await expect(c.getShipment("CANARY")).rejects.toMatchObject({ status });
  }
  expect(f.calls.length).toBe(9);
  f.faults = ["network"];
  await c.getShipment("CANARY");
  expect(JSON.stringify(f.logs)).not.toContain("CANARY");
  f.faults = [500];
  await c.optOut("A0", { operationId: "op", idempotencyKey: "same" });
  expect(f.calls.slice(-2).map((x) => x.key)).toEqual(["same", "same"]);
});
test("bounded pagination", async () => {
  const f = new Fake(),
    c = f.client();
  async function scan() {
    let count = 0;
    for await (const _ of c.iterateNdrEvents({ status: "open", per_page: 50 }))
      count++;
    return count;
  }
  f.items = [];
  expect(await scan()).toBe(0);
  for (const fault of ["bad", "cycle"]) {
    f.faults = [fault];
    await expect(scan()).rejects.toThrow();
  }
  f.items = events(2000);
  expect(await scan()).toBe(2000);
});

test("two clients using the same credential wait before attempt 31", async () => {
  const f = new Fake();
  const scope = crypto.randomUUID();
  const budget = () => {
    const reserve = limiter(db, 30, () => f.time);
    return (id: string, delay?: number) => reserve(scope + id, delay);
  };
  const a = f.client(budget()),
    b = f.client(budget());
  const start = f.time;
  for (let i = 0; i < 31; i++) await (i % 2 ? a : b).getShipment("A0");
  expect(f.calls).toHaveLength(31);
  expect(f.calls[30].time - start).toBe(60000);
});
