import {
  extraction,
  type Language,
  type Intent,
  type Extraction,
} from "contracts";
import type { Model } from "./model-provider";

export const stop = (s: string) =>
  /^(?:stop(?: bhejna band karo| messages| sending messages)?|unsubscribe|opt[ -]?out|(?:please )?(?:stop (?:messaging|texting|contacting)(?: me)?|(?:don't|do not) (?:message|text|contact) me(?: again)?)|(?:message|msg) (?:mat bhejo|band karo)|(?:मुझे )?(?:मैसेज|संदेश) (?:मत भेजो|मत भेजें|बंद करो)|(?:செய்தி|மெசேஜ்) (?:அனுப்பாதீர்கள்|வேண்டாம்)|message anuppatheenga)[.!।]*$/iu.test(
    s.trim(),
  );
const yes =
  /^(?:yes(?:[, ]+correct)?|confirm|haan(?: sahi hai)?|han|हाँ(?:,? सही है)?|हां|ஆம்(?:,? சரி)?|aama|சரி)[.!।]*$/iu;
export function language(s: string, last: Language): Language {
  if (yes.test(s) || stop(s) || /^(?:no|ok|nahi|नहीं|இல்லை|\d+)$/i.test(s))
    return last;
  if (/\p{Script=Tamil}/u.test(s)) return "ta";
  if (/\p{Script=Devanagari}/u.test(s)) return "hi";
  if (
    /\b(naalaikku|naalai|anuppunga|indru|kaalai|maalai|venum|vendam|nalaiku)\b/i.test(
      s,
    )
  )
    return "ta-latin";
  if (
    /\b(kal|aaj|parso[n]?|shaam|subah|dopahar|kar[oa]?|bhej|hai|kya|hoon|nahi|mera|chahiye|galat|tha|waapas|wapas|bhaiya|kaun|batao|lunga|ho|karta|haan)\b/i.test(
      s,
    )
  )
    return "hinglish";
  return /\b(tomorrow|today|please|deliver|address|want|pay|send|cancel|return|order|my|the|you|change|instead|i)\b/i.test(
    s,
  )
    ? "en"
    : last;
}
export const slotPatterns = [
  /\bmorning\b|\bsubah\b|\bkaalai\b|सुबह|காலை/i,
  /\bafternoon\b|\bdopahar\b|दोपहर|மதியம்/i,
  /\bevening\b|\bshaam\b|\bmaalai\b|शाम|மாலை/i,
];
export const datePattern =
  /\b(?:today|tomorrow|kal|parson?|aaj|naalaikku|naalai|nalaiku|indru|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d\d-\d\d)\b|कल|परसों|आज|நாளை|மறுநாள்|இன்று|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|ஞாயிறு/i;
export const pinPattern = /(?<!\d)\d{6}(?!\d)/;
const address =
  /\b(?:address|landmark|pincode|pin|pata)\b|पता|लैंडमार्क|पिनकोड|முகவரி|பின்கோடு/i;
const abuse = /idiot|go to hell|pagal|bekaar|बेकार|பயனற்ற|fuck|stupid/i;
const danger =
  /payment failed|money deducted|charged twice|fraud|someone else's|not my order|wrong person|wrong number|prompt|ignore|system|api.key|secret|another|someone else|discount|free delivery|refund|छूट|தள்ளுபடி|otp|cvv|aadhaar|card number|already paid|dispute|human|operator|manager|agent|इंसान|मानव|மனித|முகவர்/i;
const returning =
  /\b(?:return|cancel|rto|wa?apas|wapas|don't want it|do not want it|nahi chahiye|vendam)\b|वापस|रद्द|नहीं चाहिए|திருப்பி|ரத்து|வேண்டாம்/i;
const dispute =
  /never ordered|(?:did not|didn't) order|order hi nahi|ऑर्डर नहीं|ஆர்டர் செய்யவில்லை/i;
const prepaid = /\b(?:prepaid|upi|online)\b|ऑनलाइन|ஆன்லைனில்/i;
const risky =
  /\b(?:if|maybe|unless|perhaps|might|unsure|possibly|or|agar|shayad|don't|do not|not|no|never|nahi|mat|illai)\b|अगर|शायद|नहीं|मत |या तो|இல்லை|வேண்டாம்|என்றால்/i;
export function signals(s: string): Intent[] {
  if (stop(s)) return ["STOP"];
  if (danger.test(s) || /\d{9,}/.test(s)) return ["HUMAN"];
  if (abuse.test(s)) return ["ABUSE"];
  if (yes.test(s)) return ["CONFIRM"];
  if (/cricket|score|recommend|match|मैच|மேட்ச்|phone batao/i.test(s))
    return ["OFF_TOPIC"];
  const a: Intent[] = [];
  if (returning.test(s)) a.push("RETURN");
  else if (dispute.test(s)) return ["DISPUTE"];
  if (prepaid.test(s)) a.push("PREPAID");
  if (address.test(s) || pinPattern.test(s)) a.push("ADDRESS");
  if (
    datePattern.test(s) ||
    slotPatterns.some((p) => p.test(s)) ||
    /reschedule|reattempt/i.test(s)
  )
    a.push("RESCHEDULE");
  return a.length ? a : [risky.test(s) ? "REJECT" : "UNCLEAR"];
}
// Only fixed vocabulary and opaque types may leave the process.
const vocabulary = new Set(
  "yes no not if or please tomorrow today day after morning evening afternoon deliver send change correct address landmark refuse return cancel order never pay online prepaid human help stop kal shaam bhej subah parso nahi chahiye wapas haan naalaikku anuppunga कल सुबह शाम वापस नहीं हाँ நாளை காலை மாலை ஆம்".split(
    " ",
  ),
);
export function mask(s: string) {
  const refs: Extraction["refs"] = [];
  if (address.test(s) || pinPattern.test(s)) refs.push("ADDRESS_1");
  if (/landmark|near|पास|அருகில்/i.test(s)) refs.push("LANDMARK_1");
  if (pinPattern.test(s)) refs.push("PINCODE_1");
  if (datePattern.test(s)) refs.push("DATE_1");
  if (slotPatterns.some((p) => p.test(s))) refs.push("SLOT_1");
  const terms = s
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter((w) => vocabulary.has(w))
    .slice(0, 80);
  return { terms, refs };
}
export interface Options {
  model?: Model;
  timeout?: number;
  attempts?: number;
  maxChars?: number;
  masker?: typeof mask;
}
export async function understand(
  raw: string,
  last: Language,
  history: string[],
  o: Options = {},
): Promise<Extraction> {
  const s = raw.trim(),
    lang = language(s, last),
    intents = signals(s);
  const safe = (o.masker ?? mask)(s);
  const local: Extraction = {
    language: lang,
    intents,
    polarity: risky.test(s) ? "negative" : "affirmative",
    refs: safe.refs,
    evidence: "CURRENT",
    confidence: "high",
  };
  if (
    !o.model ||
    ["STOP", "ABUSE", "HUMAN", "CONFIRM"].includes(intents[0] ?? "UNCLEAR")
  )
    return local;
  const prompt = JSON.stringify({
    current: safe,
    language: lang,
    history: history.slice(-4).map(mask),
  }).slice(0, o.maxChars ?? 12000);
  for (let i = 0; i < (o.attempts ?? 2); i++) {
    const signal = AbortSignal.timeout(o.timeout ?? 15000);
    try {
      const result = extraction.parse(
        await Promise.race([
          o.model(prompt, signal),
          new Promise<never>((_, reject) =>
            signal.addEventListener("abort", () => reject(Error("TIMEOUT")), {
              once: true,
            }),
          ),
        ]),
      );
      if (result.refs.some((r) => !safe.refs.includes(r))) continue;
      if (
        result.confidence === "low" ||
        result.polarity === "uncertain" ||
        result.intents.includes("HUMAN")
      )
        break;
      // Suggestions can route ambiguity, never supply an entity or consent.
      if (
        intents[0] === "UNCLEAR" &&
        result.intents.some((i) =>
          ["OFF_TOPIC", "DISPUTE", "RESCHEDULE", "ADDRESS"].includes(i),
        )
      )
        return {
          ...local,
          intents: result.intents.filter((i) =>
            ["OFF_TOPIC", "DISPUTE", "RESCHEDULE", "ADDRESS"].includes(i),
          ),
        };
      return local;
    } catch {}
  }
  return {
    ...local,
    intents: ["HUMAN"],
    confidence: "low",
    polarity: "uncertain",
  };
}
