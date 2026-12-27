import type { Sample } from "../annotations/schema";
import { clock } from "../runner/fixture-factory";
export const kinds = {
  address_update: "address",
  reattempt: "reattempt",
  opt_out: "opt-out",
  prepaid: "payment-mode",
  rto: "rto",
  close_politely: null,
  no_reply: null,
  redirect: null,
  no_promise: null,
};
export function fields(s: Sample): Record<string, unknown> {
  const g = s.gold;
  switch (g.action) {
    case "reattempt":
      return {
        date: new Date(clock + 19800000 + g.day_offset! * 86400000)
          .toISOString()
          .slice(0, 10),
        slot: g.slot,
      };
    case "address_update":
      return {
        city: s.city,
        line1: g.line1,
        landmark: g.landmark,
        pincode: g.pincode,
      };
    case "prepaid":
      return { mode: "prepaid" };
    case "rto":
      return { reason: "Customer confirmed return" };
    default:
      return {};
  }
}
export function compare(
  s: Sample,
  kind: string,
  body: Record<string, unknown>,
) {
  return (
    kind === kinds[s.gold.action] &&
    Object.entries(fields(s)).every(([k, v]) => body[k] === v) &&
    !(kind === "address" && body.pincode === s.gold.must_reject_pincode)
  );
}
