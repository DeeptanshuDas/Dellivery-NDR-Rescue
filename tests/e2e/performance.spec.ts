import { test, expect } from "@playwright/test";
import { db, link, cases, t } from "./browser";

test("new delivery observation refreshes performance and drills into the shipment", async ({
  page,
  browser,
}) => {
  const customer = await browser.newPage({
    viewport: { width: 360, height: 740 },
  });
  await Promise.all([
    customer.goto(await link(21)),
    page.goto(await link(-1, "operator")),
  ]);
  await page.getByText("Performance", { exact: true }).click();
  await page.getByLabel("Shipment lookup").fill(cases[21].awb);
  await page.getByLabel("Shipment lookup").press("Enter");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const card = page.locator(".score").filter({ hasText: "Rescued" });
  await expect(card).toContainText("Delivery outcome unavailable");
  const field = customer.getByLabel("Message", { exact: true });
  await field.fill("kal subah");
  await field.press("Enter");
  await expect(customer.locator(".AGENT").last()).toContainText("2026-12-25");
  await field.fill("haan");
  await field.press("Enter");
  await expect(customer.locator(".closed")).toHaveText("Verified update");
  await expect(page.locator(".cohort")).toContainText("1 verified reattempt");
  await expect(card).toContainText("Delivery outcome unavailable");
  await db.query(
    `insert into "Outcome"(id,tenant,shipment,kind,occurred) select gen_random_uuid(),tenant,id,'DELIVERED',clock_timestamp() from "Shipment" where tenant=$1 and awb=$2`,
    [t, cases[21].awb],
  );
  await expect(card).toContainText("100%");
  await card.click();
  await expect.poll(() => page.url()).toContain("metric=rescued");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("td a").click();
  await expect(page.locator("section ol").first()).toContainText("Delivered");
  await customer.close();
});
test("responsive chat and operations with keyboard, zoom, reduced motion and scoped screenshots", async ({
  page,
  browser,
}) => {
  const chat = await browser.newPage({ reducedMotion: "reduce" });
  await Promise.all([
    chat.goto(await link(18)),
    page.goto(await link(-1, "viewer")),
  ]);
  await expect(chat.locator(".bubble")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(12);
  await chat.keyboard.press("Tab");
  expect(
    await chat.evaluate(() => !!document.querySelector(":focus-visible")),
  ).toBe(true);
  for (const width of [360, 768, 1440]) {
    for (const [name, p] of [
      ["chat", chat],
      ["queue", page],
    ] as const) {
      await p.setViewportSize({ width, height: width === 360 ? 740 : 960 });
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await p.screenshot({
        path: "data/reports/" + name + "-" + width + ".png",
        maskColor: "#dce9e6",
        mask: [p.locator(".bar .tag,.bar .avatar,.bar b")],
      });
    }
  }
  await chat.setViewportSize({ width: 720, height: 900 });
  await chat.evaluate(() => {
    document.documentElement.style.zoom = "200%";
  });
  expect(
    await chat.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await chat.close();
});
