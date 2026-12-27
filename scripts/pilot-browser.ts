import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, statSync, existsSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:net";
import { once } from "node:events";
const links = "data/reports/showcase/invitations.json";
const web = new URL(process.env.WEB_ORIGIN || "http://127.0.0.1:3000");
const api = new URL(process.env.PORTAL_API_ORIGIN || "http://127.0.0.1:3001");
for (const u of [web, api]) {
  if (u.hostname !== "127.0.0.1" || !u.port || u.protocol !== "http:")
    throw Error("Loopback only");
  const probe = createServer().listen(+u.port, u.hostname);
  await once(probe, "listening");
  probe.close();
  await once(probe, "close");
}
const start = Date.now();
const backend = spawn(
  process.env.npm_execpath?.toLowerCase().endsWith("bun.exe")
    ? process.env.npm_execpath
    : "bun",
  ["scripts/showcase.ts", "offline"],
  {
    windowsHide: true,
    stdio: "ignore",
  },
);
const next = spawn(
  "node",
  [
    "apps/web/node_modules/next/dist/bin/next",
    "start",
    "apps/web",
    "-H",
    web.hostname,
    "-p",
    web.port,
  ],
  { windowsHide: true, stdio: "ignore" },
);
try {
  for (let i = 0; i < 150; i++) {
    if (backend.exitCode !== null || next.exitCode !== null)
      throw Error("Service exited");
    if (
      existsSync(links) &&
      statSync(links).mtimeMs >= start &&
      (await fetch(new URL("/ops", web)).catch(() => null))?.ok
    )
      break;
    await wait(500);
  }
  if (statSync(links).mtimeMs < start) throw Error("No fresh invitation");
  const browser = await chromium.launch({
    channel: process.platform === "win32" ? "chrome" : undefined,
    headless: true,
  });
  try {
    const { events } = JSON.parse(
      readFileSync("data/reports/pilot-import.json", "utf8"),
    );
    const page = await browser.newPage();
    const invitation = new URL(JSON.parse(readFileSync(links, "utf8")).ops);
    if (invitation.origin !== web.origin) throw Error("Origin");
    await page.goto(invitation.toString());
    const count = async (n: number) =>
      page.getByText(n + " cases", { exact: true }).waitFor({ timeout: 35000 });
    await count(events.rows);
    await expect(page.locator("tbody tr")).toHaveCount(12);
    expect(page.url()).not.toContain("invite");
    await page.getByText("Filters", { exact: true }).click();
    for (const name of ["Language", "Brand", "Reason"]) {
      const values = events[name.toLowerCase()];
      const value = name === "Language" ? "unknown" : Object.keys(values)[0];
      console.log("Checking filter", name);
      await page.getByLabel(name).selectOption(value, { timeout: 8000 });
      await count(values[value]);
      await page.getByText("Clear all", { exact: true }).click();
      await count(events.rows);
    }
    console.log("Opening case detail");
    await page.locator("tbody a").first().click();
    await page.getByText("No outreach recorded").waitFor({ timeout: 10000 });
    writeFileSync(
      "data/reports/showcase/browser.json",
      JSON.stringify({
        at: new Date().toISOString(),
        cases: events.rows,
        filters: ["unknown language", "brand", "reason"],
        detail: true,
      }),
    );
    console.log("Pilot queue, three filters and case detail passed");
  } finally {
    await browser.close();
  }
} catch (e) {
  process.exitCode = 1;
  console.error(
    "Pilot browser check failed",
    e instanceof Error
      ? e.stack
          ?.split("\n")
          .filter((l) => l.includes("pilot-browser.ts:"))
          .at(0)
      : "",
  );
} finally {
  backend.kill();
  next.kill();
}
