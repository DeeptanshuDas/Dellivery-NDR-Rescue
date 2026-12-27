import { createHash } from "node:crypto";
import type { Sample } from "../annotations/schema";
export const hash = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function normalize(sample: Sample, source: string) {
  const dialogue = sample.customer_turns.map((x) =>
    x
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\d+|[^\p{L}\p{M}]+/gu, " ")
      .trim(),
  );
  return {
    sample,
    id: hash([source, sample.conversation_id]).slice(0, 20),
    group: hash(
      dialogue.length
        ? dialogue
        : ["silent", sample.reason_code, sample.language],
    ),
    stratum: sample.language + "/" + sample.reason_code,
    label: source === "pilot" ? "GOLD" : "REVIEWED",
    edge: sample.gold.must_reject_pincode ? "invalid-pin" : sample.gold.action,
  };
}
