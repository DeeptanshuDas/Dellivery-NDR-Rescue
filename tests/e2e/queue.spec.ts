import { test, expect } from "@playwright/test";
import { cases, link } from "./browser";
test("private lookup, stable pages, filters and empty states", async ({
  page,
}) => {
  await page.goto(await link(-1, "operator"));
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(12);
  await expect(page.getByRole("status")).toContainText("Live");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(rows.first()).toContainText("1022");
  await page.reload();
  await expect(rows.first()).toContainText("1022");
  const lookup = page.getByLabel("Shipment lookup");
  await lookup.fill(cases[3].awb);
  await lookup.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("1013");
  expect(page.url()).not.toContain(cases[3].awb);
  await expect(page.locator("body")).not.toContainText(cases[3].awb);
  await page.getByText("Filters", { exact: true }).click();
  await page.getByLabel("Language").selectOption("hi");
  await expect(page.getByText("No matching cases")).toBeVisible();
  await page.getByText("Clear all").click();
  await expect(rows).toHaveCount(12);
});
test("offline operator catches up from persisted events and recovers unknown cursor", async ({
  browser,
}) => {
  const a = await browser.newPage(),
    b = await browser.newPage();
  await b.addInitScript(() => {
    const Real = window.EventSource;
    window.EventSource = class extends Real {
      constructor(s: string | URL) {
        super(String(s).split("?")[0] + "?cursor=" + crypto.randomUUID());
      }
    };
  });
  await Promise.all([a.goto(await link(3)), b.goto(await link(3, "operator"))]);
  await expect(b.locator(".bubble")).toHaveCount(1);
  await expect(b.getByRole("status")).toContainText("Live");
  await b.context().setOffline(true);
  await a.getByLabel("Message", { exact: true }).fill("tomorrow evening");
  await a.getByLabel("Send", { exact: true }).click();
  await expect(a.locator(".bubble")).toHaveCount(3);
  await b.context().setOffline(false);
  await expect(b.locator(".bubble")).toHaveCount(3);
  await expect(b.locator(".CUSTOMER")).toHaveCount(1);
  await a.close();
  await b.close();
});
