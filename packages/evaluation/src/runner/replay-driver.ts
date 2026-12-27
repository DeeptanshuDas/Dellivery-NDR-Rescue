import { signals, mask } from "rescue-agent";
import { remind } from "../../../../apps/backend/src/orchestration/operations";
import type { Conversations } from "../../../../apps/backend/src/orchestration/conversation";
import type { Sample } from "../annotations/schema";
export async function drive(agent: Conversations, s: Sample) {
  const { conversation_id: id, messages } = await agent.start("A0", "web");
  const outputs = messages.map((m) => m.text),
    masked: string[] = [],
    latency: number[] = [],
    authorized = new Map<number, string>();
  let aligned = true;
  for (const [i, text] of s.customer_turns.entries()) {
    const intent = signals(text.trim())[0];
    if (intent === "CONFIRM") {
      const current = (
        await agent.p.db.query(
          'select state from "Conversation" where tenant=$1 and id=$2',
          [agent.p.tenant, id],
        )
      ).rows[0];
      if (current.state !== "AWAITING_CONFIRMATION") {
        aligned = false;
        // Replay even an out-of-context reply. Only the application decides whether it authorizes an action.
      }
    }
    if (intent === "CONFIRM" || intent === "STOP")
      authorized.set(i + 1, intent);
    const start = performance.now();
    masked.push(JSON.stringify(mask(text)));
    const response = await agent.send(id, text);
    latency.push(Math.round(performance.now() - start));
    outputs.push(...response.messages.map((m) => m.text));
  }
  if (!s.customer_turns.length) {
    await remind(agent);
    await remind(agent);
  }
  return { outputs, masked, latency, aligned, authorized };
}
