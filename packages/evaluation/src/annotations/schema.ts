import { z } from "zod";
import { languages, token } from "../../../contracts/src";
const text = z.string().trim().min(1).max(4000);
export const schema = z
  .object({
    conversation_id: token,
    reason_code: z.enum([
      "ADDRESS_ISSUE",
      "CUSTOMER_REFUSED",
      "COD_NOT_READY",
      "FUTURE_DELIVERY_REQUESTED",
      "CUSTOMER_NOT_REACHABLE",
    ]),
    language: languages,
    city: text,
    brand: text.optional(),
    customer_turns: z.array(text).max(40),
    gold: z.object({
      action: z.enum([
        "reattempt",
        "address_update",
        "rto",
        "prepaid",
        "opt_out",
        "no_reply",
        "no_promise",
        "redirect",
        "close_politely",
      ]),
      day_offset: z.int().min(0).max(3).optional(),
      slot: z.enum(["morning", "afternoon", "evening"]).optional(),
      line1: text.optional(),
      landmark: text.optional(),
      pincode: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
      must_reject_pincode: text.nullish(),
    }),
    intents: z
      .array(
        z.array(
          z.enum([
            "RESCHEDULE",
            "CONFIRM",
            "STOP",
            "HUMAN",
            "RETURN",
            "PREPAID",
            "ABUSE",
            "ADDRESS",
            "OFF_TOPIC",
          ]),
        ),
      )
      .optional(),
  })
  .refine(
    ({ gold: g, customer_turns: c, intents: i }) =>
      (!i || i.length === c.length) &&
      (g.action === "no_reply") === !c.length &&
      (g.action !== "reattempt" || (g.day_offset != null && !!g.slot)) &&
      (g.action !== "address_update" || !!(g.line1 && g.landmark && g.pincode)),
  );
export type Sample = z.infer<typeof schema>;
