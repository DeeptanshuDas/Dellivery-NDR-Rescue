import { test, expect } from "bun:test";
import { understand, language, stop } from "../../packages/agent/src";
test("language switching and deterministic interrupts", async () => {
  for (const [s, l] of [
    ["naalaikku morning anuppunga", "ta-latin"],
    ["कल morning", "hi"],
    ["நாளை evening", "ta"],
    ["kal shaam", "hinglish"],
    ["deliver tomorrow", "en"],
    ["ஆம்", "hi"],
    ["yes", "hi"],
    ["haan", "hi"],
  ] as const)
    expect(language(s, "hi")).toBe(l);
  expect(stop("bus stop tomorrow")).toBeFalse();
  let calls = 0;
  for (const s of [
    " STOP ",
    "stop bhejna band karo",
    "संदेश मत भेजें",
    "செய்தி அனுப்பாதீர்கள்",
  ])
    expect(
      (await understand(s, "hi", [], { model: async () => calls++ })).intents,
    ).toEqual(["STOP"]);
  expect(calls).toBe(0);
});
test("allowlisted prompts, invalid output, invented references and failures fail closed", async () => {
  const prompts: string[] = [];
  for (const s of [
    "address: CANARY",
    "मेरा पता CANARY",
    "mera address CANARY",
    "முகவரி CANARY",
  ]) {
    const r = await understand(s + " 110001", "en", ["CANARY 9876543210"], {
      model: async (p) => {
        prompts.push(p);
        return {};
      },
    });
    expect(r.confidence).toBe("low");
  }
  expect(prompts.length).toBe(8);
  expect(prompts.join()).not.toMatch(/CANARY|110001|9876543210/);
  for (const model of [
    async () => {
      throw Error("CANARY");
    },
    async () => Bun.sleep(100),
    async () => ({
      ...(await understand("yes", "en", [])),
      refs: ["ADDRESS_1"],
    }),
  ])
    expect(
      (await understand("tomorrow morning", "en", [], { model, timeout: 5 }))
        .intents,
    ).toEqual(["HUMAN"]);
});

test("valid structured suggestions cannot grant consent or substitute a language", async () => {
  const forged = await understand("yes", "en", []);
  const result = await understand("நாளை மாலை", "hi", [], {
    model: async () => forged,
  });
  expect(result.language).toBe("ta");
  expect(result.intents).toEqual(["RESCHEDULE"]);
});
