import { expect, test } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const offline = process.env.PRACTICE_OFFLINE === "true";
const origin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3000";
const url = offline
  ? pathToFileURL(resolve("data/reports/DeliveryRescue-Demo.html")).href
  : origin + "/demo";

test("multilingual rescheduling requires consent and replay adds no duplicate", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) || r.method() !== "GET")
      requests.push(r.method());
  });
  await page.goto(url);
  const suggestion = page.locator(".walk-choices button").first();
  const changes = page.locator(".walk-summary strong");
  for (const lang of ["en", "hi", "hinglish", "ta", "ta-latin"]) {
    await page.getByLabel("Starting language").selectOption(lang);
    await expect(page.locator(".walk-choices button")).toHaveCount(3);
    await suggestion.click();
    await expect(
      page.getByRole("heading", { name: "Awaiting confirmation" }),
    ).toBeVisible({ timeout: 3000 });
    await expect(changes).toHaveText("0");
    await expect(page.locator(".Agent").last()).toContainText(
      /\d{4}-\d{2}-\d{2}/,
    );
    await suggestion.click();
    await expect(changes).toHaveText("1", { timeout: 3000 });
    await page.getByText("Replay last write").click();
    await expect(page.getByText(/Replay 1 .* 0 new changes/)).toBeVisible();
    await expect(changes).toHaveText("1");
  }
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(changes).toHaveText("0");
  expect(requests).toEqual([]);
});
test("practice handles serviceability, landmark, prepaid, return and handoff on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(url);
  const first = page.locator(".walk-choices button").first();
  const choose = page.getByLabel("Scenario");
  const changes = page.locator(".walk-summary strong");
  for (const scenario of [
    "ADDRESS_ISSUE",
    "COD_NOT_READY",
    "CUSTOMER_REFUSED",
  ]) {
    await choose.selectOption(scenario);
    if (scenario === "ADDRESS_ISSUE") {
      const message = page.getByLabel("Customer message");
      await message.fill("Address: 42 Example Road, Green Park, Delhi, 110099");
      await message.press("Enter");
      await expect(page.locator(".Agent").last()).toContainText("pincode", {
        timeout: 3000,
      });
      await first.click();
      await expect(page.locator(".Agent").last()).toContainText("landmark", {
        timeout: 3000,
      });
    }
    await first.click();
    await expect(changes).toHaveText("0");
    await expect(page.locator(".walk-summary h3")).toHaveText(
      "Awaiting confirmation",
      { timeout: 3000 },
    );
    await first.click();
    await expect(changes).toHaveText("1", { timeout: 3000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  }
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByText("Ask a person").click();
  await page.getByText("Take over chat").click();
  await page.getByLabel("Operator message").fill("I can check the order.");
  await page.getByLabel("Send message").click();
  await expect(page.locator(".Operator")).toContainText("I can check");
  await expect(changes).toHaveText("0");
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: "STOP" }).click();
  await expect(page.locator(".walk-summary h3")).toHaveText("Messages stopped");
  await expect(page.getByLabel("Customer message")).toHaveCount(0);
});
test("a Saturday practice suggests Monday and permits a revised slot", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2027-01-02T08:00:00Z"));
  await page.goto(url);
  await page
    .getByText("2027-01-04 morning", { exact: true })
    .click({ timeout: 5000 });
  await page.getByText("2027-01-04 evening", { exact: true }).click();
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(page.locator(".walk-summary")).toContainText(
    "2027-01-04 evening",
  );
});
