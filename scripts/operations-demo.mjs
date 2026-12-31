// Windows rehearsal by default. A hosted session always requires --live.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

process.chdir(resolve(import.meta.dirname, ".."));
const bun = resolve(
  "data/reports/node_modules/@oven/bun-windows-x64/bin/bun.exe",
);
const ctl = resolve(
  "data/reports/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
);
const cluster = resolve("data/reports/ready-pg");
const mode = process.argv[2];
if (
  process.argv.length > 3 ||
  (mode && !["--live", "--check"].includes(mode))
) {
  throw Error("Usage: node scripts/operations-demo.mjs [--check | --live]");
}
if (mode === "--live") {
  console.log("Live Vercel sandbox. Confirmations can change carrier records.");
  const live = spawnSync(
    existsSync(bun) ? bun : "bun",
    ["scripts/operate.ts", "--open"],
    {
      env: { ...process.env, ENABLE_LIVE_SANDBOX_TESTS: "true" },
      stdio: "inherit",
    },
  );
  if (live.error) throw live.error;
  process.exit(live.status ?? 1);
}
if (![bun, ctl, resolve(cluster, "PG_VERSION")].every(existsSync)) {
  throw Error(
    "Prepared Windows demo files missing. Follow Quick start in README.md.",
  );
}
const env = {
  ...process.env,
  DATABASE_URL: "postgresql://showcase@127.0.0.1:55578/readiness_test",
  WEB_ORIGIN: "http://127.0.0.1:3450",
  PORTAL_API_ORIGIN: "http://127.0.0.1:3451",
  BACKEND_URL: "http://127.0.0.1:3451",
  AI_PROVIDER: "local",
  ENABLE_LIVE_SANDBOX_TESTS: "false",
  ENABLE_EVAL_HOOKS: "false",
  DEMO_WALL_CLOCK: "true",
  DEMO_COUNT: "24",
};
function run(command, ...args) {
  const result = spawnSync(command, args, { env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw Error(
      `Demo step failed: ${args[0]} (${result.status ?? result.signal})`,
    );
  }
}

// The foreground children also receive Ctrl+C. Keep the parent alive for pg_ctl.
process.on("SIGINT", () => {
  process.exitCode = 130;
});
// Next writes BUILD_ID before static generation finishes. A stopped build
// can leave it behind even though next start cannot serve the demo.
const webBuild = [
  "BUILD_ID",
  "prerender-manifest.json",
  "routes-manifest.json",
  "server/app/demo.html",
];
if (!webBuild.every((file) => existsSync(resolve("apps/web/.next", file)))) {
  console.log("Building the web app for the demo.");
  run(bun, "run", "build:web");
}
run(
  ctl,
  "-D",
  cluster,
  "-l",
  "data/reports/ready-server.log",
  "-o",
  "-h 127.0.0.1 -p 55578 -c max_connections=90 -c shared_buffers=64MB",
  "-w",
  "start",
);
try {
  if (mode === "--check") {
    run(
      bun,
      "tests/e2e/run.ts",
      "--grep",
      "public proof and invitation|practice presenter|public-demo.spec.ts",
    );
  } else {
    run(bun, "tests/e2e/run.ts", "--present");
  }
} finally {
  run(ctl, "-D", cluster, "-m", "fast", "-w", "stop");
}
