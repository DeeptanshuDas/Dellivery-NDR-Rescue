import { generateText, Output } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { extraction } from "contracts";
import { system } from "./prompts/v1";
export type Model = (prompt: string, signal: AbortSignal) => Promise<unknown>;
type Usage = (input?: number, output?: number) => void;
export function openrouter(
  key: string,
  name: string,
  transport?: typeof fetch,
  usage?: Usage,
) {
  return openai(
    key,
    name.includes("/") ? name : "openai/" + name,
    {
      baseURL: "https://openrouter.ai/api/v1",
      fetch: transport,
    },
    usage,
  );
}
export function openai(
  key: string,
  name: string,
  options: Pick<
    NonNullable<Parameters<typeof createOpenAI>[0]>,
    "fetch" | "baseURL"
  > = {},
  usage?: Usage,
): Model {
  const model = createOpenAI({ apiKey: key, ...options }).chat(name);
  return async (prompt, abortSignal) => {
    const result = await generateText({
      model,
      system,
      prompt,
      abortSignal,
      output: Output.object({ schema: extraction }),
      maxRetries: 0,
      maxOutputTokens: 350,
    });
    usage?.(result.usage.inputTokens, result.usage.outputTokens);
    return result.output;
  };
}
