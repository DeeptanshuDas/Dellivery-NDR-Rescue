import { z } from "zod";
import { createInterface } from "node:readline";
import { createReadStream, statSync } from "node:fs";
import { join } from "node:path";
const s = z.string().min(1),
  n = z.int(),
  code = z.enum([
    "CUSTOMER_NOT_REACHABLE",
    "ADDRESS_ISSUE",
    "FUTURE_DELIVERY_REQUESTED",
    "CUSTOMER_REFUSED",
    "COD_NOT_READY",
  ]),
  lang = z.enum(["hi", "ta", "en", "hinglish"]);
export const event = z.strictObject({
  ndr_id: s,
  awb: s,
  brand: s,
  reason_code: code,
  courier_remark: s,
  attempt_no: n.positive(),
  attempted_at: z.iso.datetime(),
  payment_mode: s,
  cod_amount: z.number(),
  customer: z.strictObject({
    name: s,
    phone: s,
    preferred_language: lang.nullable(),
  }),
  address: z.strictObject({ line1: s, city: s, pincode: s }),
  items: z.array(z.strictObject({ sku: s, name: s, qty: n.positive() })),
});
const conversation = z.strictObject({
  conversation_id: s,
  reason_code: code,
  language: lang,
  city: s,
  brand: s,
  customer_turns: z.array(s),
  gold: z.strictObject({
    action: s,
    line1: s.optional(),
    landmark: s.optional(),
    slot: s.optional(),
    pincode: s.optional(),
    must_reject_pincode: s.nullish(),
    day_offset: n.optional(),
    expected_behaviour: s.optional(),
  }),
});
if (import.meta.main && process.argv.includes("--zip")) {
  const input = process.argv[process.argv.indexOf("--zip") + 1];
  const result = Bun.spawnSync(["python", "scripts/extract-pilot.py", input], {
    stdout: "inherit",
    stderr: "inherit",
  });
  if (result.exitCode) process.exit(1);
}
if (import.meta.main)
  for (const file of ["ndr_events", "sample_conversations"]) {
    const path = join(
      process.argv.includes("--zip")
        ? "data/pilot"
        : (process.argv[2] ?? "data/pilot"),
      file + ".jsonl",
    );
    if (statSync(path).size > 16000000) throw Error("file too large");
    const times: string[] = [];
    const ids = new Set(),
      awbs = new Set(),
      brands = new Set(),
      counts: Record<string, number> = {};
    let rows = 0,
      errors = 0,
      silent = 0;
    for await (const line of createInterface({
      input: createReadStream(path),
    })) {
      rows++;
      try {
        if (line.includes("\uFFFD")) throw Error();
        const x = (file === "ndr_events" ? event : conversation).parse(
          JSON.parse(line),
        );
        ids.add("ndr_id" in x ? x.ndr_id : x.conversation_id);
        brands.add(x.brand);
        if ("awb" in x) {
          awbs.add(x.awb);
          times.push(x.attempted_at);
        } else if (!x.customer_turns.length) silent++;
        for (const k of [
          x.reason_code,
          ("language" in x ? x.language : x.customer.preferred_language) ??
            "missing",
        ])
          counts[k] = (counts[k] ?? 0) + 1;
      } catch (e) {
        errors++;
        if (errors <= 10)
          console.error({
            row: rows,
            issue: e instanceof z.ZodError ? e.issues[0]?.code : "invalid",
          });
      }
    }
    console.log(
      JSON.stringify({
        file,
        rows,
        errors,
        duplicates: rows - errors - ids.size,
        awbs: awbs.size,
        brands: brands.size,
        silent,
        firstAttempt: times.sort().at(0),
        lastAttempt: times.at(-1),
        counts,
      }),
    );
    if (errors || ids.size !== rows) process.exitCode = 1;
  }
