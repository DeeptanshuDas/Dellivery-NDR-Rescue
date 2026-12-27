import { expect, test } from "bun:test";
import { openrouter, mask } from "../../packages/agent/src";
test("OpenRouter uses chat completions with redacted structured input", async () => {
  const sample = {
    intents: ["RESCHEDULE"],
    language: "en",
    polarity: "affirmative",
    confidence: "high",
    refs: ["DATE_1"],
    evidence: "CURRENT",
  };
  let captured = "";
  const provider = openrouter(
    "synthetic",
    "gpt-4.1-mini",
    Object.assign(
      async (
        url: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ) => {
        captured = String(url) + " " + String(init?.body);
        return Response.json({
          id: "test",
          created: 1,
          model: "test",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: JSON.stringify(sample) },
              finish_reason: "stop",
            },
          ],
        });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  expect(
    await provider(
      JSON.stringify(mask("tomorrow PrivateCanary")),
      new AbortController().signal,
    ),
  ).toEqual(sample);
  expect(captured).toContain("https://openrouter.ai/api/v1/chat/completions");
  expect(captured).toContain("openai/gpt-4.1-mini");
  expect(captured).not.toContain("PrivateCanary");
});
