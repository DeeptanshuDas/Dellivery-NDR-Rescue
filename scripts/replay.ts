import { db } from "../tests/db";
import { load, replay } from "../packages/evaluation/src/replay";
try {
  const samples = await load("data/pilot/sample_conversations.jsonl");
  const master = crypto.randomUUID();
  const rows: Awaited<ReturnType<typeof replay>>[] = [];
  for (let i = 0; i < samples.length; i += 5)
    rows.push(
      ...(await Promise.all(
        samples.slice(i, i + 5).map((s) => replay(s, master)),
      )),
    );
  const breakdown = (k: "language" | "reason" | "action") =>
    Object.fromEntries(
      Object.entries(Object.groupBy(rows, (x) => x[k])).map(([a, g]) => [
        a,
        {
          n: g!.length,
          correct: g!.filter((x) => x.ok).length,
          aligned: g!.filter((x) => x.aligned).length,
          wrong: g!.reduce((n, x) => n + x.wrong, 0),
        },
      ]),
    );
  const latency = rows.flatMap((x) => x.latency).sort((a, b) => a - b);
  const totals = Object.fromEntries(
    (
      [
        "turns",
        "wrong",
        "duplicate",
        "leak",
        "badConsent",
        "promises",
        "verified",
        "planned",
        "review",
        "requests",
        "retries",
        "clarifications",
        "script",
        "aligned",
        "ok",
      ] as const
    ).map((k) => [k, rows.reduce((n, x) => n + Number(x[k]), 0)]),
  );
  console.log(
    JSON.stringify(
      {
        samples: rows.length,
        totals,
        p50ms: latency[Math.floor(latency.length * 0.5)],
        p95ms: latency[Math.floor(latency.length * 0.95)],
        action: breakdown("action"),
        reason: breakdown("reason"),
        language: breakdown("language"),
      },
      null,
      2,
    ),
  );
  if (rows.length !== 300 || rows.some((x) => !x.ok || !x.script))
    process.exitCode = 1;
} catch {
  console.error("Replay failed without emitting customer data");
  process.exitCode = 1;
} finally {
  await db.end();
}
