import { test, expect } from "@playwright/test";
import { db, link, cases, t } from "./browser";
test("one conversation persists across two authenticated contexts and reload", async ({
  browser,
}) => {
  const a = await browser.newPage({ viewport: { width: 360, height: 740 } }),
    b = await browser.newPage();
  await Promise.all([a.goto(await link(0)), b.goto(await link(0, "operator"))]);
  for (const p of [a, b]) await expect(p.locator(".bubble")).toHaveCount(1);
  await a.getByLabel("Message", { exact: true }).fill("tomorrow morning");
  const start = Date.now();
  await a.getByRole("button", { name: "Send", exact: true }).click();
  await expect(b.locator(".CUSTOMER")).toHaveCount(1);
  console.log("operator message ms", Date.now() - start);
  for (const p of [a, b]) {
    await expect(p.locator(".bubble")).toHaveCount(3);
    expect(p.url()).not.toContain("invite");
    await p.reload();
    await expect(p.locator(".bubble")).toHaveCount(3);
    await expect(p.locator(".CUSTOMER")).toHaveText(/tomorrow morning/);
  }
  expect(
    (
      await db.query(
        'select * from "Reminder" where tenant=$1 and conversation=$2',
        [t, cases[0].id],
      )
    ).rowCount,
  ).toBe(1);
  await a.close();
  await b.close();
});
