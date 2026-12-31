import { createHash } from "node:crypto";
import { z } from "zod";

// Golden snapshot from a clean deployment of the four migrations, with RLS
// enabled on every contract table. Covers every expected and observed property
// of the 23 table diffs. Do not regenerate from a failing target.
const reference =
  "d2d6d419007c333fb87b7be64a00d61331066f44c6a80ab6ae235d31bad92358";
const report = z.object({
  formatVersion: z.literal(1),
  commandId: z.literal("db.verify"),
  exitCode: z.literal(4),
  result: z.object({
    mode: z.literal("full"),
    outcome: z.literal("schema-drift"),
    schemaVerification: z.literal("performed"),
    spaces: z.tuple([
      z.object({
        spaceId: z.literal("app"),
        issues: z
          .array(
            z
              .object({
                path: z.tuple([
                  z.literal("database"),
                  z.literal("public"),
                  z.string(),
                ]),
                expected: z
                  .object({ rlsEnabled: z.literal(false) })
                  .passthrough(),
                actual: z.object({ rlsEnabled: z.literal(true) }).passthrough(),
              })
              .strict(),
          )
          .length(23),
      }),
    ]),
  }),
});
function canonical(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canonical);
  if (!x || typeof x !== "object") return x;
  return Object.fromEntries(
    Object.keys(x)
      .sort()
      .map((k) => {
        const a = canonical((x as Record<string, unknown>)[k]);
        if (
          ["foreignKeys", "uniques", "indexes"].includes(k) &&
          Array.isArray(a)
        )
          a.sort((l, r) =>
            JSON.stringify(l) < JSON.stringify(r)
              ? -1
              : JSON.stringify(l) === JSON.stringify(r)
                ? 0
                : 1,
          );
        return [k, a];
      }),
  );
}
function hash(items: z.infer<typeof report>["result"]["spaces"][0]["issues"]) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        canonical([...items].sort((a, b) => (a.path[2] < b.path[2] ? -1 : 1))),
      ),
    )
    .digest("hex");
}
export function matchesProtectedSchema(value: unknown) {
  const parsed = report.safeParse(value);
  return (
    parsed.success && hash(parsed.data.result.spaces[0].issues) === reference
  );
}
