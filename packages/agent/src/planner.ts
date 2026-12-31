import {
  availableSlots,
  validate,
  action,
  pin,
  type Action,
  type Extraction,
} from "contracts";
import { datePattern, pinPattern, slotPatterns, signals } from "./understand";
import { describe, say, type Reply } from "./replies";
type Addr = Partial<Extract<Action, { kind: "address" }>["body"]>;
export interface Memory {
  trusted?: Addr;
  address?: Addr;
  date?: string;
  slot?: "morning" | "afternoon" | "evening";
  pending?: Action[];
  misses?: number;
  addressDone?: boolean;
  needAddress?: boolean;
  missingLandmark?: boolean;
}
export interface Decision {
  state:
    | "AWAITING_CONFIRMATION"
    | "EXECUTING"
    | "COLLECTING_INFORMATION"
    | "CLOSED"
    | "HUMAN_REVIEW"
    | "OPTED_OUT";
  memory: Memory;
  reply?: string;
  actions?: Action[];
  consent?: "DIRECT" | "CONFIRM" | "STOP";
  reason: string;
}
export type Policy = {
  enforceSlots?: boolean;
  prepaid: boolean;
  direct?: boolean;
};
const slots = ["morning", "afternoon", "evening"] as const;
const weekdays = [
  "sunday|रविवार|ஞாயிறு",
  "monday|सोमवार|திங்கள்",
  "tuesday|मंगलवार|செவ்வாய்",
  "wednesday|बुधवार|புதன்",
  "thursday|गुरुवार|வியாழன்",
  "friday|शुक्रवार|வெள்ளி",
  "saturday|शनिवार|சனி",
];
export function dates(now: number) {
  const start = Math.floor((now + 19800000) / 86400000) * 86400000;
  return [0, 1, 2, 3]
    .map((i) => new Date(start + i * 86400000))
    .filter((d) => d.getUTCDay() !== 0)
    .map((d) => d.toISOString().slice(0, 10));
}
function day(s: string, now: number) {
  const start = Math.floor((now + 19800000) / 86400000) * 86400000;
  const add = (n: number) =>
    new Date(start + n * 86400000).toISOString().slice(0, 10);
  const normalized = s.replace(/day after tomorrow|நாளை மறுநாள்/gi, "parso");
  const tokens = normalized.match(new RegExp(datePattern, "gi"));
  if (tokens?.length !== 1) return;
  const d = tokens[0].toLowerCase();
  if (/^\d/.test(d)) return d;
  if (
    /^(kal|कल)$/.test(d) &&
    !slotPatterns.some((r) => r.test(s)) &&
    !/deliver|bhej|भेज|आना|aana/i.test(s)
  )
    return;
  if (/^(parson?|परसों|மறுநாள்)$/.test(d)) return add(2);
  if (/today|aaj|आज|இன்று/.test(d)) return add(0);
  const w = weekdays.findIndex((k) => new RegExp(k).test(d));
  if (w >= 0) {
    const diff = (7 + w - new Date(start).getUTCDay()) % 7;
    return diff ? add(diff) : undefined;
  }
  return add(1);
}
function parseAddress(s: string, m: Memory) {
  const a: Addr = { ...m.address };
  const pins = s.match(new RegExp(pinPattern, "g")) ?? [];
  if (pins.length > 1) return {};
  const code = pins[0];
  if (code) a.pincode = code;
  else if (/\d/.test(s) && !/^(?:landmark)/i.test(s)) delete a.pincode;
  const parts = s
    .replace(
      /^.*?(?:wrong|galat hai|गलत है|தவறு|missing tha|missing)[।.]\s+(?:it is )?/iu,
      "",
    )
    .replace(/^.*?(?:address|pata|पता|முகவரி)\s*[:=-]\s*/i, "")
    .split(",")
    .map((p) => p.trim());
  const lm = (x: string) =>
    x
      .replace(/^(?:near|landmark|लैंडमार्क)\s*[:=-]?\s*/i, "")
      .replace(/\s+(?:ke paas|ke pas|के पास|அருகில்)$/i, "")
      .trim();
  if (parts.length >= 3 && /\d/.test(parts.at(-1)!)) {
    const fields = parts.slice(0, -1);
    const marked = (field: string) =>
      /^(?:near|landmark)\s|(?:ke paas|ke pas|के पास|அருகில்)$/i.test(field);
    const index = fields.findIndex(marked);
    if (index >= 0) {
      if (index === 0 || fields.length - index > 2) return {};
      a.line1 = fields.slice(0, index).join(", ");
      a.landmark = lm(fields[index]!);
      a.city = fields[index + 1] ?? m.trusted?.city;
    } else if (fields.length === 3) {
      [a.line1, a.landmark, a.city] = fields;
    } else if (fields.length === 2) {
      [a.line1, a.city] = fields;
      delete a.landmark;
    } else return {};
  } else if (/^landmark\s*[:=-]/i.test(s))
    return { ...m.trusted, ...a, landmark: lm(s) };
  else if (m.missingLandmark && !code) a.landmark = lm(s);
  else if (
    code &&
    !a.line1 &&
    /^(?:change|update) (?:only )?(?:pin|pincode) (?:to )?\d{6}$/i.test(s)
  )
    return { ...m.trusted, pincode: code };
  return a;
}
export async function plan(
  raw: string,
  x: Extraction,
  previous: Memory,
  now: number,
  policy: Policy,
  check: (p: string) => Promise<boolean>,
): Promise<Decision> {
  const s = raw.trim(),
    l = x.language,
    k = x.intents[0] ?? "UNCLEAR",
    m = structuredClone(previous),
    pending = m.pending;
  delete m.pending;
  const review = (reason: string): Decision => ({
    state: "HUMAN_REVIEW",
    memory: m,
    reason,
    reply: say(l, "review"),
  });
  const ask = (reason: Reply, invalid = false): Decision => {
    if (invalid && (m.misses = (m.misses ?? 0) + 1) >= 3)
      return review("REPEATED_INVALID");
    return {
      state: "COLLECTING_INFORMATION",
      memory: m,
      reason,
      reply:
        say(l, reason) + (reason === "date" ? " " + dates(now).join(", ") : ""),
    };
  };
  const execute = (
    actions: Action[],
    consent: Decision["consent"],
  ): Decision => {
    const first = actions[0];
    if (!first) return review("MISSING_ACTION");
    return {
      state: consent === "STOP" ? "OPTED_OUT" : "EXECUTING",
      memory: m,
      actions,
      consent,
      reason: first.kind,
    };
  };
  if (k === "STOP") return execute([{ kind: "opt-out", body: {} }], "STOP");
  if (k === "ABUSE")
    return {
      state: "CLOSED",
      memory: m,
      reason: k,
      reply: say(l, "close") + " " + say(l, "support"),
    };
  if (k === "HUMAN" && /refund|discount|free delivery|छूट|தள்ளுபடி/i.test(s))
    return { ...review(k), reply: say(l, "review") + " " + say(l, "options") };
  if (k === "HUMAN" || k === "DISPUTE" || x.confidence === "low")
    return review(k);
  if (k === "OFF_TOPIC") return m.misses ? review(k) : ask("redirect", true);
  if (k === "CONFIRM" && signals(s)[0] === "CONFIRM" && pending) {
    try {
      for (const a of pending) {
        validate(a, now);
        if (
          policy.enforceSlots &&
          a.kind === "reattempt" &&
          !availableSlots(a.body.date, now).includes(a.body.slot)
        )
          return ask("slot", true);
        if (a.kind === "payment-mode" && !policy.prepaid)
          return review("POLICY");
      }
    } catch {
      return ask("date", true);
    }
    return execute(pending, "CONFIRM");
  }
  const offer = (actions: Action[]): Decision => {
    m.pending = actions;
    m.misses = 0;
    return {
      state: "AWAITING_CONFIRMATION",
      memory: m,
      actions,
      reason: "confirm",
      reply: say(l, "confirm") + " — " + describe(l, actions) + "?",
    };
  };
  if (
    /\b(if|unless|maybe|might|or|perhaps|agar|shayad|possibly|instead of)\b|अगर|शायद|என்றால்/i.test(
      s,
    ) ||
    x.polarity === "uncertain"
  )
    return ask("UNKNOWN", true);
  if (
    x.intents.length > 1 &&
    !(
      x.intents.length === 2 &&
      x.intents.includes("ADDRESS") &&
      x.intents.includes("RESCHEDULE")
    )
  )
    return review("CONFLICT");
  if (k === "RETURN") {
    delete m.address;
    delete m.slot;
    delete m.date;
    if (
      /\b(?:never return|not return|no return|not cancel|no cancel|not now|not today)|don't return|do not|don't cancel|नहीं भेज|mat |not tomorrow|not want .*return(ed)?$/i.test(
        s,
      )
    )
      return ask("UNKNOWN", true);
    return offer([
      { kind: "rto", body: { reason: "Customer confirmed return" } },
    ]);
  }
  if (k === "PREPAID") {
    delete m.address;
    delete m.slot;
    delete m.date;
    if (
      !policy.prepaid ||
      /don't|do not want|not prepaid|no online|nahi chahiye/i.test(s)
    )
      return review("POLICY");
    return offer([{ kind: "payment-mode", body: { mode: "prepaid" } }]);
  }
  if (k === "REJECT" || k === "CONFIRM") {
    delete m.date;
    delete m.slot;
    delete m.address;
    return ask("UNKNOWN", true);
  }
  const corrected = s.replace(
    /^(?:no[, ]+)?not (?:tomorrow|today|morning|afternoon|evening)[, ]+(?=\w+ instead)/i,
    "",
  );
  if (
    /\b(no(?!\.? is missing)|not|never|don't|cancel|mat|yesterday|last|next week)\b|मत |வேண்டாம்/i.test(
      corrected,
    ) ||
    (/nahi|नहीं|இல்லை/i.test(corrected) && !/nahi tha|नहीं था/i.test(corrected))
  ) {
    delete m.date;
    delete m.slot;
    return ask("date", true);
  }
  const addressLike =
    s.includes(",") &&
    (/\d/.test(s) ||
      /\b(?:road|street|lane|colony|nagar|sector|house|flat|block|apartment|near|landmark|pincode)\b/i.test(
        s,
      ));
  if (k === "UNCLEAR" && !m.missingLandmark && !m.needAddress && !addressLike)
    return ask("UNKNOWN", true);
  const schedule = x.intents.includes("RESCHEDULE");
  const pieces = s.split(/\s*;\s*/);
  if (schedule) {
    const found = slots.filter((_, i) => slotPatterns[i]?.test(corrected));
    if (found.length > 1) {
      delete m.slot;
      return ask("slot", true);
    }
    if (found.length) m.slot = found[0];
    if (datePattern.test(corrected)) m.date = day(corrected, now);
  }
  const actions: Action[] = [];
  if (
    k === "ADDRESS" ||
    m.address ||
    m.missingLandmark ||
    m.needAddress ||
    (!schedule && addressLike)
  ) {
    if (k === "ADDRESS" || m.missingLandmark || addressLike)
      m.address = parseAddress(pieces[0] ?? s, m);
    const a = m.address ?? {};
    if (!pin.safeParse(a.pincode).success)
      return ask(a.line1 || /\d/.test(s) ? "pin" : "ADDRESS_ISSUE", true);
    if (!a.landmark && a.line1 && a.city) {
      m.missingLandmark = true;
      return ask("landmark");
    }
    const parsed = action.safeParse({ kind: "address", body: a });
    if (
      !parsed.success ||
      !a.pincode ||
      !a.line1 ||
      !/\d/.test(a.line1) ||
      (pieces.length === 1 && schedule && s.includes(","))
    )
      return ask("ADDRESS_ISSUE", true);
    m.missingLandmark = false;
    try {
      if (!(await check(a.pincode))) {
        delete a.pincode;
        return ask("pin", true);
      }
    } catch {
      return review("PIN_UNAVAILABLE");
    }
    actions.push(parsed.data);
  }
  if (schedule || m.date || m.slot) {
    if (!m.date || !dates(now).includes(m.date)) {
      delete m.date;
      return ask("date", true);
    }
    if (
      policy.enforceSlots &&
      m.slot &&
      !availableSlots(m.date, now).includes(m.slot)
    )
      delete m.slot;
    if (!m.slot) return ask("slot");
    actions.push(
      validate(
        {
          kind: "reattempt",
          body: { date: m.date, slot: m.slot, note: "Customer confirmed" },
        },
        now,
      ),
    );
    if (
      policy.direct &&
      actions.length === 1 &&
      /^schedule delivery \d{4}-\d\d-\d\d (morning|afternoon|evening)$/i.test(s)
    )
      return execute(actions, "DIRECT");
  }
  return actions.length ? offer(actions) : ask("UNKNOWN", true);
}
