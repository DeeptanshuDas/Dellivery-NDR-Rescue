import { test, expect } from "@playwright/test";
import { origin, link } from "./browser";
test("public proof and invitation-scoped simulator", async ({ page }) => {
  await page.goto(origin);
  await expect(page.getByText("300 / 300", { exact: true })).toBeVisible();
  await page.getByText("Inspect scenarios and recovery").click();
  await expect(page.getByText("Inconclusive", { exact: true })).toBeVisible();
  await expect(page.getByText(/PostgreSQL connected/)).toBeVisible();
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
