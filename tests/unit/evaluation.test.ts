import { test, expect } from "bun:test";
import { synthetic } from "../../packages/evaluation/src/runner/fixture-factory";
import { split } from "../../packages/evaluation/src/dataset/split";
import {
  aggregate,
  latency,
} from "../../packages/evaluation/src/metrics/aggregate";
import {
  compare,
  fields,
} from "../../packages/evaluation/src/assertions/actions";
import { schema } from "../../packages/evaluation/src/annotations/schema";
import { Fake } from "../fake";
test("stable grouped split and missing labels do not inflate accuracy", () => {
  const samples = synthetic(),
    first = samples[0];
  samples.push({
    ...first,
    conversation_id: "variant",
    reason_code: "CUSTOMER_REFUSED",
  });
  const rows = split(samples, "synthetic", 37);
  expect(rows[0].split).toBe(rows.at(-1)!.split);
  expect(rows).toEqual(split(samples, "synthetic", 37));
  expect(
    schema.safeParse({ ...first, gold: { action: "reattempt" } }).success,
  ).toBeFalse();
  expect(aggregate([], "deterministic").overall.outcome.rate).toBeNull();
  expect(latency([100, 2, 1])).toEqual({ n: 3, p50: 2, p95: 100 });
  expect(compare(first, "reattempt", fields(first))).toBeTrue();
  expect(
    compare(first, "reattempt", { ...fields(first), slot: "evening" }),
  ).toBeFalse();
  expect(compare(first, "rto", fields(first))).toBeFalse();
});
test("fixture ledger ignores conflicting retries and hides first read", async () => {
  const f = new Fake(),
    url = new URL("http://127.0.0.1/v1/shipments/A0/reattempt");
  const init = {
    headers: { Authorization: "test", "Idempotency-Key": "one" },
    body: '{"date":"2026-12-25","slot":"morning","note":"test"}',
  };
  f.hiddenReads = 1;
  f.faults = ["drop"];
  await expect(f.fetch(url, init)).rejects.toThrow();
  const snapshot = () => f.client().getShipment("A0");
  expect((await snapshot()).timeline).toHaveLength(0);
  expect((await f.fetch(url, { ...init, body: "{}" })).status).toBe(409);
  expect((await f.fetch(url, init)).ok).toBeTrue();
  expect(f.effects).toHaveLength(1);
  expect(f.effects[0].body).toBe(init.body);
  expect((await snapshot()).timeline).toHaveLength(1);
});
