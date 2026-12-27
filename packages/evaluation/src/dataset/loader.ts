import { schema } from "../annotations/schema";
import { event } from "../../../contracts/src";
import type { ZodType } from "zod";
async function read<T>(path: string, type: ZodType<T>, key: (x: T) => string) {
  const f = Bun.file(path);
  if (!f.size || f.size > 16_000_000) throw Error("size");
  const ids = new Set<string>();
  return new TextDecoder("utf-8", { fatal: true })
    .decode(await f.arrayBuffer())
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      try {
        const x = type.parse(JSON.parse(line));
        const id = key(x);
        if (ids.has(id)) throw Error();
        ids.add(id);
        return x;
      } catch {
        throw Error("invalid or duplicate row " + (i + 1));
      }
    });
}
export const load = (path = "data/pilot/sample_conversations.jsonl") =>
  read(path, schema, (x) => x.conversation_id);
export const events = () =>
  read("data/pilot/ndr_events.jsonl", event, (x) => x.ndr_id);
