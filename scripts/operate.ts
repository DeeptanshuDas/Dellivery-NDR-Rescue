import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { z } from "zod";
import {
  demoOrigin as base,
  verifyDemoOrigin,
} from "../apps/backend/src/demo-origin";

// Never take a bearer destination from a command-line URL, Host header or redirect.
const file = "data/reports/operations-link.txt";
const token = process.env.OPS_TOKEN;
const id = z.uuid();
async function call(path: string, post = false) {
  const response = await fetch(base + path, {
    method: post ? "POST" : "GET",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: post ? "{}" : undefined,
    signal: AbortSignal.timeout(240000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}
async function main() {
  if (!token || !/^[\w-]{32,128}$/.test(token)) throw Error("OPS_TOKEN");
  if (process.env.ENABLE_LIVE_SANDBOX_TESTS !== "true")
    throw Error("LIVE_DISABLED");
  await verifyDemoOrigin(base, token);
  const status = await call("/api/portal/status");
  if (
    status.database !== "connected" ||
    status.worker === "manual" ||
    status.carrier === "blocked"
  )
    throw Error("STATUS");
  const tick = async (chatOnly = false) =>
    z
      .boolean()
      .parse(
        (await call("/api/demo/tick" + (chatOnly ? "?chat=1" : ""), true))
          .worked,
      );
  const last = Date.parse(status.lastSync);
  const fresh = Number.isFinite(last) && Date.now() - last < 5 * 60000;
  const run = fresh ? null : id.parse((await call("/api/ndr/sync", true)).id);
  console.log("Starting the hosted worker. Keep this terminal open.");
  let previous = -1;
  let synced = fresh;
  const step = async () => {
    await tick();
    if (synced) return true;
    const state = await call("/api/sync-runs/" + run);
    if (
      state.status === "FAILED" ||
      (state.status === "SUCCEEDED" && !state.total)
    )
      throw Error("SYNC");
    if (state.pages !== previous) {
      previous = z.number().parse(state.pages);
      console.log("Committed pages", previous);
    }
    synced = state.status === "SUCCEEDED";
    if (synced) console.log("Feed sync complete.");
    return state.total > 0;
  };
  if ((await call("/api/ndr?limit=1")).items.length) {
    await tick(true);
  } else {
    const deadline = Date.now() + 10 * 60000;
    while (!(await step())) {
      if (Date.now() > deadline) throw Error("SYNC");
      await Bun.sleep(2500);
    }
  }
  if (!synced) console.log("Cases are available. The feed is still syncing.");
  if (
    (await call("/health/ready")).ready !== true ||
    !(await call("/api/ndr?limit=1")).items.length
  )
    throw Error("QUEUE");
  const path = z
    .string()
    .regex(/^\/ops#invite=[a-f0-9]{64}$/)
    .parse((await call("/api/demo/operator", true)).path);
  mkdirSync("data/reports", { recursive: true });
  writeFileSync(file, base + path, { mode: 0o600 });
  const cleanup = () => rmSync(file, { force: true });
  setTimeout(cleanup, 120000).unref();
  process.once("exit", cleanup);
  console.log("Worker and queue verified. Keep this window open.");
  const opened =
    process.platform === "win32" &&
    process.argv.includes("--open") &&
    (await Bun.spawn(
      [
        "powershell.exe",
        "-NoProfile",
        "-Command",
        "Start-Process -FilePath $env:RESCUE_LIVE_LINK",
      ],
      {
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          RESCUE_LIVE_LINK: base + path,
        },
        stdout: "ignore",
        stderr: "ignore",
      },
    ).exited) === 0;
  if (!opened) {
    console.log(
      "Open the invitation from another PowerShell window within two minutes.",
    );
    console.log(
      "Start-Process (Get-Content -Raw data/reports/operations-link.txt)",
    );
  }
  // A full feed page can take longer than an interactive chat turn.
  // Let a second, sequential poller recover chats without claiming feed jobs.
  let stopped = false;
  async function drive(chatOnly: boolean) {
    while (!stopped) {
      await Bun.sleep(4000);
      if (stopped) return;
      if (chatOnly) await tick(true);
      else await step();
    }
  }
  try {
    await Promise.all([drive(false), drive(true)]);
  } finally {
    stopped = true;
    cleanup();
  }
}
main().catch((error) => {
  console.error(
    "Demo stopped.",
    error instanceof Error &&
      /^(HTTP \d{3}|OPS_TOKEN|LIVE_DISABLED|STATUS|SYNC|QUEUE|ORIGIN_UNVERIFIED)$/.test(
        error.message,
      )
      ? error.message
      : "Network or response check failed.",
    "Review the queue and carrier history before retrying.",
  );
  process.exitCode = 1;
});
