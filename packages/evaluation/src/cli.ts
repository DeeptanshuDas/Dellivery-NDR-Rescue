import {
  mkdirSync,
  readFileSync,
  existsSync,
  openSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { openai, openrouter, type Model } from "rescue-agent";
import { load } from "./dataset/loader";
import { hash } from "./dataset/normalize";
import { split } from "./dataset/split";
import { synthetic } from "./runner/fixture-factory";
import { aggregate, type Row } from "./metrics/aggregate";
import { save } from "./report/json";
import { markdown } from "./report/markdown";
const root = "data/reports/evaluation";
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const num = (n: number, d: number) =>
  z.coerce.number().int().positive().max(n).default(d);
async function main() {
  const args = process.argv.slice(3);
  if (args[0] === "--") args.shift();
  const opts = parseArgs({
    args,
    options: Object.fromEntries(
      [
        "mode",
        "source",
        "seed",
        "limit",
        "concurrency",
        "seconds",
        "split",
        "language",
        "reason",
        "resume",
        "calls",
      ].map((k) => [k, { type: "string" as const }]),
    ),
  }).values;
  const cmd = process.argv[2];
  if (cmd === "report") {
    const id = z.uuid().parse(opts.resume ?? read(root + "/last.json")),
      dir = root + "/" + id;
    const meta = read(dir + "/meta.json"),
      rows: Row[] = read(dir + "/rows.json");
    const a = aggregate(rows, meta.mode);
    save(dir + "/summary.json", a);
    await Bun.write(dir + "/report.md", markdown(a, meta));
    console.log(dir, a.overall);
    if (
      rows.length !== meta.total ||
      rows.some((x) => !x.ok || x.modelErrors || !x.script || x.stop === false)
    )
      process.exitCode = 1;
    return;
  }
  const cfg = z
    .object({
      mode: z.enum(["deterministic", "model"]).default("deterministic"),
      source: z.enum(["pilot", "synthetic"]).default("pilot"),
      seed: num(2147483647, 20261227),
      limit: num(2000, 2000),
      concurrency: num(8, 4),
      seconds: num(3600, 600),
      split: z.enum(["all", "development", "held-out"]).default("all"),
      language: z.enum(["en", "hi", "ta", "hinglish"]).optional(),
      reason: z
        .string()
        .regex(/^[A-Z_]{2,40}$/)
        .optional(),
      calls: num(25, 5),
    })
    .parse(opts);
  const samples = cfg.source === "pilot" ? await load() : synthetic();
  const cases = split(samples, cfg.source, cfg.seed)
    .filter(
      (x) =>
        (cfg.split === "all" || x.split === cfg.split) &&
        (!cfg.language || x.sample.language === cfg.language) &&
        (!cfg.reason || x.sample.reason_code === cfg.reason),
    )
    .slice(0, cfg.limit);
  if (!cases.length) throw Error();
  console.log({
    selected: cases.length,
    heldOut: cases.filter((c) => c.split === "held-out").length,
  });
  if (cmd === "validate") return;
  if (cmd !== "run") throw Error();
  const usage = { input: 0, output: 0, unknown: 0 };
  const observe = (input?: number, output?: number) => {
    usage.input += input ?? 0;
    usage.output += output ?? 0;
    if (input == null || output == null) usage.unknown++;
  };
  const id = opts.resume ? z.uuid().parse(opts.resume) : crypto.randomUUID(),
    dir = root + "/" + id,
    config = { ...cfg, version: 2, digest: hash(samples), total: cases.length };
  let model: Model | undefined,
    calls = 0;
  if (cfg.mode === "model") {
    const providerName = z
      .enum(["openai", "openrouter"])
      .parse(process.env.EVAL_PROVIDER);
    const key = process.env.EVAL_MODEL_KEY,
      name = process.env.EVAL_MODEL_NAME;
    if (
      !key ||
      !name ||
      opts.resume ||
      (cfg.source === "pilot" &&
        process.env.ENABLE_MASKED_PILOT_MODEL !== "true") ||
      process.env.ENABLE_PAID_EVAL !== "true" ||
      cfg.concurrency !== 1 ||
      !opts.calls
    )
      throw Error();
    const provider =
      providerName === "openrouter"
        ? openrouter(key, name, undefined, observe)
        : openai(key, name, {}, observe);
    let next = 0;
    model = async (p, s) => {
      if (++calls > cfg.calls) throw Error();
      await Bun.sleep(Math.max(0, next - Date.now()));
      s.throwIfAborted();
      next = Date.now() + 2000;
      return provider(p, s);
    };
  }
  mkdirSync(root, { recursive: true });
  if (!opts.resume) mkdirSync(dir);
  const meta = opts.resume
    ? read(dir + "/meta.json")
    : {
        ...config,
        id,
        provider: model ? process.env.EVAL_PROVIDER : "local",
        model: model ? process.env.EVAL_MODEL_NAME : null,
        started: new Date().toISOString(),
        configHash: hash(config),
      };
  if (meta.configHash !== hash(config)) throw Error();
  const lock = dir + "/running";
  closeSync(openSync(lock, "wx"));
  try {
    if (!opts.resume) save(dir + "/meta.json", meta);
    const file = dir + "/rows.json",
      rows: Row[] = existsSync(file) ? read(file) : [];
    if (
      new Set(rows.map((x) => x.id)).size !== rows.length ||
      rows.some((x) => !cases.some((c) => c.id === x.id))
    )
      throw Error("ROW_SCOPE");
    const todo = cases.filter((c) => !rows.some((x) => x.id === c.id));
    const { db } = await import("../../../tests/db");
    try {
      const { replay } = await import("./runner/scenario-runner"),
        end = Date.now() + cfg.seconds * 1000,
        master = crypto.randomUUID();
      const worker = async () => {
        while (Date.now() < end && (!model || calls < cfg.calls)) {
          const item = todo.shift();
          if (!item) return;
          const { id, edge, label, split, sample } = item;
          try {
            const result = await replay(sample, master, model);
            rows.push({ ...result, id, edge, label, split });
            save(file, rows);
          } catch {
            save(dir + "/" + id + ".error.json", {
              id,
              category: "runner-or-fixture",
            });
            process.exitCode = 1;
          }
        }
      };
      await Promise.all(Array.from({ length: cfg.concurrency }, worker));
      rows.sort((a, b) => a.id.localeCompare(b.id));
      save(file, rows);
      const a = aggregate(rows, cfg.mode);
      if (model)
        save(dir + "/usage.json", {
          ...usage,
          calls: Math.min(calls, cfg.calls),
        });
      save(dir + "/summary.json", a);
      await Bun.write(dir + "/report.md", markdown(a, meta));
      save(root + "/last.json", id);
      if (
        cfg.mode === "deterministic" &&
        cfg.source === "pilot" &&
        cases.length === samples.length
      )
        save(root + "/pilot.json", id);
      console.log(dir, a.overall);
      if (
        rows.length !== cases.length ||
        rows.some(
          (x) => !x.ok || x.modelErrors || !x.script || x.stop === false,
        )
      )
        process.exitCode = 1;
    } finally {
      await db.end();
    }
  } finally {
    unlinkSync(lock);
  }
}
main().catch(() => {
  console.error(
    "Evaluation failed. Check validated options, test database and private run directory.",
  );
  process.exitCode = 1;
});
