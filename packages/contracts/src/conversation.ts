import { z } from "zod";
export const languages = z.enum(["en", "hi", "hinglish", "ta", "ta-latin"]);
export type Language = z.infer<typeof languages>;
export const intent = z.enum([
  "RESCHEDULE",
  "ADDRESS",
  "PREPAID",
  "RETURN",
  "DISPUTE",
  "HUMAN",
  "ABUSE",
  "OFF_TOPIC",
  "REJECT",
  "CONFIRM",
  "UNCLEAR",
  "STOP",
]);
export type Intent = z.infer<typeof intent>;
export const extraction = z.strictObject({
  intents: z.array(intent).min(1).max(5),
  language: languages,
  polarity: z.enum(["affirmative", "negative", "uncertain"]),
  confidence: z.enum(["low", "medium", "high"]),
  refs: z
    .array(z.enum(["ADDRESS_1", "PINCODE_1", "DATE_1", "SLOT_1", "LANDMARK_1"]))
    .max(5),
  evidence: z.literal("CURRENT"),
});
export type Extraction = z.infer<typeof extraction>;
