import { expect, test } from "bun:test";
import { shipment, type Action } from "../../packages/contracts/src";
import { verifyAction } from "../../apps/backend/src/execution";
test("sandbox evidence requires exact fresh event and shipment state", () => {
  const input: Action = {
    kind: "reattempt",
    body: { date: "2026-12-25", slot: "evening", note: "synthetic-reference" },
  };
  const row = { key: "k", kind: input.kind, baseline: "[]" };
  const s = shipment.parse({
    awb: "A0",
    status: "REATTEMPT_SCHEDULED",
    next_attempt: { date: input.body.date, slot: input.body.slot },
    timeline: [
      {
        event: "REATTEMPT_SCHEDULED",
        at: "2026-12-24T10:10:10Z",
        detail: "2026-12-25 evening: synthetic-reference",
      },
    ],
  });
  expect(verifyAction(row, s, input)).toBe(s.timeline[0].id);
  expect(
    verifyAction(
      { ...row, baseline: JSON.stringify([s.timeline[0].id]) },
      s,
      input,
    ),
  ).toBeUndefined();
  expect(
    verifyAction(row, { ...s, next_attempt: null }, input),
  ).toBeUndefined();
  expect(
    verifyAction(row, s, {
      ...input,
      body: { ...input.body, note: "elsewhere" },
    }),
  ).toBeUndefined();
  expect(
    verifyAction(row, { ...s, timeline: s.timeline.concat(s.timeline) }, input),
  ).toBeUndefined();
});
