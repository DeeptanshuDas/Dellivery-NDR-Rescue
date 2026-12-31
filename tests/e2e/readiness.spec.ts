import { test, expect } from "@playwright/test";
import { origin, link } from "./browser";
import { cases, db, t } from "./browser";
import { readFileSync } from "node:fs";

if (process.env.DEMO_WALL_CLOCK === "true") {
  test("practice presenter completes a booking through the operations console", async ({
    page,
  }) => {
    const { ops } = JSON.parse(
      readFileSync("data/reports/portal-demo.json", "utf8"),
    );
    await page.goto(ops);
    const shipment = page.getByRole("link", { name: /1010$/ });
    await expect(shipment).toBeVisible();
    await page.screenshot({ path: "data/reports/practice-queue.png" });
    await shipment.click();
    const opened = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Open customer chat" }).click();
    const chat = await opened;
    const field = chat.getByLabel("Message", { exact: true });
    const saturday =
      new Date().toLocaleDateString("en-US", {
        timeZone: "Asia/Kolkata",
        weekday: "long",
      }) === "Saturday";
    await field.fill(
      saturday ? "day after tomorrow morning" : "tomorrow morning",
    );
    await field.press("Enter");
    await expect(chat.locator(".AGENT").last()).toContainText(
      /\d{4}-\d{2}-\d{2}/,
    );
    await field.fill("yes");
    await field.press("Enter");
    await expect(chat.locator(".closed")).toHaveText("Verified update");
    const result = await db.query(
      "select kind from demo_effects where tenant=$1 and awb=$2",
      [t, cases[0].awb],
    );
    expect(result.rows).toEqual([{ kind: "reattempt" }]);
    await expect(page.locator(".evidence")).toContainText("Verified evidence");
    await chat.screenshot({ path: "data/reports/practice-booking.png" });
    await page.screenshot({
      path: "data/reports/practice-case.png",
      fullPage: true,
    });
  });
}
test("public proof and invitation-scoped simulator", async ({ page }) => {
  await page.goto(origin);
  await expect(page.getByText("300 / 300", { exact: true })).toBeVisible();
  await page.getByText("Inspect scenarios and recovery").click();
  const { hosted, fixture } = JSON.parse(
    readFileSync("reports/pilot-summary.json", "utf8"),
  ).evidence;
  for (const { scenario } of fixture.results) {
    const result = hosted.results.find(
      (item: { scenario: string }) => item.scenario === scenario,
    );
    const row = page
      .locator("details")
      .filter({ hasText: "Inspect scenarios and recovery" })
      .getByText(scenario, { exact: true })
      .locator("..");
    const verdict = !result
      ? "Skipped"
      : result.pass && result.exact && result.attributable && result.verified
        ? "Pass"
        : result.newEvents === undefined
          ? "Inconclusive"
          : "Fail";
    await expect(row).toContainText(verdict);
  }
  await expect(
    page.getByText(/PostgreSQL connected.*Worker active.*TMS simulated/),
  ).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(await link(22, "viewer"));
  await expect(
    page.getByRole("heading", { name: "Conversation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open customer chat" }),
  ).toHaveCount(0);
  await page.goto("about:blank");
  await page.goto(await link(22, "operator"));
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open customer chat" }).click();
  const chat = await opened;
  await expect(chat.getByRole("log")).toBeVisible();
  await expect(chat).toHaveURL(/\/chat\/[a-f0-9-]+$/);
});
