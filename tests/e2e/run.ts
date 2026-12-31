import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";

const api = new URL(process.env.PORTAL_API_ORIGIN || "http://127.0.0.1:3001");
const web = new URL(process.env.WEB_ORIGIN || "http://127.0.0.1:3000");
const db = new URL(process.env.DATABASE_URL!);
if (
  db.hostname !== "127.0.0.1" ||
  !/^\/\w+_test$/.test(db.pathname) ||
  db.search
)
  throw Error("Use a disposable loopback *_test database");
for (const url of [api, web]) {
  if (url.hostname !== "127.0.0.1" || url.protocol !== "http:" || !url.port)
    throw Error("Loopback origins required");
  const probe = createServer().listen(+url.port, url.hostname);
  await once(probe, "listening");
  probe.close();
  await once(probe, "close");
}
const children: ChildProcess[] = [];
function start(binary: string, args: string[]) {
  const child = spawn(binary, args, {
    stdio: ["pipe", "inherit", "inherit"],
    windowsHide: true,
  });
  children.push(child);
  return child;
}
async function ready(child: ChildProcess, url: URL) {
  for (let i = 0; i < 240 && child.exitCode === null; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(2000),
        redirect: "error",
      });
      await res.body?.cancel();
      if (res.ok) return;
    } catch {}
    await Bun.sleep(500);
  }
  throw Error("Test service did not start at " + url.origin);
}
try {
  const demo = start(process.execPath, ["tests/e2e/demo.ts", "--suite"]);
  const next = start("node", [
    "apps/web/node_modules/next/dist/bin/next",
    "start",
    "apps/web",
    "-H",
    "127.0.0.1",
    "-p",
    web.port,
  ]);
  await Promise.all([
    ready(demo, new URL("/health/ready", api)),
    ready(next, new URL("/ops", web)),
  ]);
  if (process.argv.includes("--present")) {
    console.log(
      "Local practice only. The carrier is simulated. Keep this window open.",
    );
    console.log(
      "Choose shipment 1010 in Operations, then select Open customer chat.",
    );
    const { ops } = await Bun.file("data/reports/portal-demo.json").json();
    if (
      !new RegExp("^/ops#invite=[a-f0-9]{64}$").test(
        ops.slice(web.origin.length),
      ) ||
      !ops.startsWith(web.origin)
    )
      throw Error("Invalid practice invitation");
    const launcher = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Start-Process -FilePath $env:RESCUE_PRACTICE_URL",
      ],
      {
        windowsHide: true,
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          RESCUE_PRACTICE_URL: ops,
        },
      },
    );
    const [code] = await once(launcher, "exit");
    if (code !== 0) throw Error("Cannot open browser");
    console.log("Press Enter here to stop the demo and shut down PostgreSQL.");
    const stopped = await Promise.race([
      once(demo, "exit").then(() => false),
      once(next, "exit").then(() => false),
      once(process.stdin, "data").then(() => true),
    ]);
    process.stdin.pause();
    if (!stopped) throw Error("Practice service exited");
  } else {
    const suite = start("node", [
      "node_modules/@playwright/test/cli.js",
      "test",
      "--config",
      "tests/e2e/playwright.config.ts",
      ...process.argv.slice(2),
    ]);
    const [code] = await once(suite, "exit");
    process.exitCode = code ?? 1;
  }
} finally {
  for (const child of children) child.stdin?.end();
  await Bun.sleep(600);
  for (const child of children) if (child.exitCode === null) child.kill();
}
