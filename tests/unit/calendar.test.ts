import { test, expect } from "bun:test";
import { validate, pin } from "../../packages/contracts/src";
test("IST midnight and calendar constraints", () => {
  const midnight = Date.parse("2026-12-23T18:30:00Z");
  const check = (date: string, t = midnight) =>
    validate(
      { kind: "reattempt", body: { date, slot: "morning", note: "" } },
      t,
    );
  expect(() => check("2026-12-23", midnight - 1)).not.toThrow();
  for (const date of [
    "2026-12-23",
    "2026-12-27",
    "2026-12-28",
    "2026-02-29",
    "2026-12-32",
  ])
    expect(() => check(date)).toThrow();
  expect(() => check("2026-12-26", midnight - 1)).not.toThrow();
  expect(() => check("2028-02-29", Date.parse("2028-02-28"))).not.toThrow();
  expect(pin.safeParse("12345").success).toBe(false);
});
