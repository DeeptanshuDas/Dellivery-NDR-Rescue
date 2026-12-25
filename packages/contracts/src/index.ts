import { z } from "zod";
export const token = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const pin = z.string().regex(/^[1-9]\d{5}$/);
export const event = z.object({
  ndr_id: token,
  awb: token,
  reason_code: token,
  attempted_at: z.iso.datetime({ offset: true }),
});
export type Event = z.infer<typeof event>;
export const page = z.object({
  items: z.array(event).max(50),
  next_page: z.int().positive().nullable(),
});
export const signal = z.object({
  type: z.literal("ndr.created"),
  data: z.object({ ndr_id: token, awb: token }),
});
export const shipment = z.object({
  awb: token,
  status: token,
  timeline: z.array(
    z.object({
      id: token,
      idempotency_key: z.string().optional(),
      action: token.optional(),
      applied: z.boolean().optional(),
    }),
  ),
});
export type Snapshot = z.infer<typeof shipment>;
const text = z.string().trim().min(1).max(300);
export const action = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("reattempt"),
    body: z.strictObject({
      date: z.iso.date(),
      slot: z.enum(["morning", "afternoon", "evening"]),
      note: z.string().max(300),
    }),
  }),
  z.strictObject({
    kind: z.literal("address"),
    body: z.strictObject({
      line1: text,
      landmark: text,
      city: text,
      pincode: pin,
    }),
  }),
  z.strictObject({
    kind: z.literal("payment-mode"),
    body: z.strictObject({ mode: z.literal("prepaid") }),
  }),
  z.strictObject({
    kind: z.literal("rto"),
    body: z.strictObject({ reason: text }),
  }),
  z.strictObject({ kind: z.literal("opt-out"), body: z.strictObject({}) }),
]);
export type Action = z.infer<typeof action>;
export function validate(input: unknown, now: number) {
  const result = action.safeParse(input);
  if (!result.success) throw Error("INVALID_ACTION");
  const a = result.data;
  if (a.kind === "reattempt") {
    const day = Date.parse(a.body.date),
      today = Math.floor((now + 19800000) / 86400000) * 86400000;
    if (
      day < today ||
      day > today + 259200000 ||
      new Date(day).getUTCDay() === 0
    )
      throw Error("INVALID_DATE");
  }
  return a;
}
