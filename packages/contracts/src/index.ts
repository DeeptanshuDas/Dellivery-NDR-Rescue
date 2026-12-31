import { z } from "zod";
export const token = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const pin = z.string().regex(/^[1-9]\d{5}$/);
export const event = z.object({
  ndr_id: token,
  awb: token,
  reason_code: token,
  brand: z.string().trim().min(1).max(100).nullish(),
  customer: z.object({ preferred_language: z.string().nullish() }).optional(),
  status: z.enum(["open", "closed"]).optional(),
  attempted_at: z.iso.datetime({ offset: true }),
});
export type Event = z.infer<typeof event>;
const cursor = z.int().positive().nullable();
export const page = z.union([
  z.object({ items: z.array(event).max(50), next_page: cursor }),
  z
    .object({ data: z.array(event).max(50), next_page: cursor })
    .transform((x) => ({ items: x.data, next_page: x.next_page })),
]);
export const signal = z.object({
  type: z.literal("ndr.created"),
  data: z.object({ ndr_id: token, awb: token }),
});
export const shipment = z.object({
  awb: token,
  status: token,
  address: z
    .object({
      line1: z.string(),
      city: z.string(),
      pincode: z.string(),
      landmark: z.string().optional(),
    })
    .optional(),
  next_attempt: z.object({ date: z.iso.date(), slot: token }).nullish(),
  payment_mode: token.optional(),
  opted_out: z.boolean().optional(),
  timeline: z.array(
    z.union([
      z.object({
        id: token,
        idempotency_key: z.string().optional(),
        action: token.optional(),
        applied: z.boolean().optional(),
      }),
      z
        .object({
          at: z.iso.datetime({ offset: true }),
          event: token,
          detail: z.string().max(2000),
        })
        .transform((e) => ({
          ...e,
          id: e.event + "_" + e.at.replace(/[^0-9]/g, ""),
          applied: undefined,
          idempotency_key: undefined,
          action: undefined,
        })),
    ]),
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
export function availableSlots(date: string, now: number) {
  const local = now + 19800000;
  const start = Date.parse(date);
  const endHour = { morning: 12, afternoon: 17, evening: 24 };
  return (["morning", "afternoon", "evening"] as const).filter(
    (slot) => local < start + endHour[slot] * 3600000,
  );
}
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
export * from "./conversation";
export * from "./portal";
