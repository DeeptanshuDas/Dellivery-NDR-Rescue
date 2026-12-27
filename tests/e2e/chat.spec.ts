import { test, expect, type Page } from "@playwright/test";
import { db, link, cases, t } from "./browser";
async function say(page: Page, text: string) {
  const field = page.getByLabel("Message", { exact: true });
  await field.fill(text);
  await field.press("Enter");
}
for (const [i, text, yes] of [
  [4, "tomorrow morning", "yes"],
  [5, "kal subah", "haan"],
  [6, "कल सुबह", "हाँ"],
  [11, "நாளை காலை", "ஆம்"],
] as const)
  test("verified reschedule " + i, async ({ page }) => {
    await page.goto(await link(i));
    await say(page, text);
    await expect(page.locator(".AGENT").last()).toContainText("2026-12-25");
    await say(page, yes);
    await expect(page.locator(".closed")).toHaveText("Verified update");
    await page.reload();
    await expect(page.locator(".AGENT").last()).toContainText("2026-12-25");
    const rows = (
      await db.query("select * from demo_effects where tenant=$1 and awb=$2", [
        t,
        cases[i].awb,
      ])
    ).rows;
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].body)).toMatchObject({
      slot: "morning",
      date: "2026-12-25",
    });
  });
test("mobile IME multiline draft, stale date, Sunday, serviceability, STOP", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(await link(8));
  const field = page.getByLabel("Message", { exact: true });
  await field.fill("नमस्ते");
  await field.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await field.press("Shift+Enter");
  await expect(page.locator(".CUSTOMER")).toHaveCount(0);
  for (const date of ["2026-12-23", "2026-12-27"]) {
    const count = await page.locator(".AGENT").count();
    await say(page, date + " morning");
    await expect(page.locator(".AGENT")).toHaveCount(count + 1);
  }
  await say(page, "Address: 20 Test Street, landmark Park, City, 999999");
  await expect(page.locator(".AGENT").last()).toContainText(/pincode|review/i);
  await say(page, "STOP");
  await expect(page.locator(".closed")).toContainText("stopped");
  expect(
    (
      await db.query(
        'select status from "Reminder" where tenant=$1 and conversation=$2',
        [t, cases[8].id],
      )
    ).rows[0].status,
  ).toBe("CANCELLED");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("duplicate invitation, dropped POST and stable input ID", async ({
  page,
}) => {
  const url = await link(9);
  await page.goto(url);
  await expect(page.locator(".bubble")).toHaveCount(1);
  await page.goto(url);
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  await expect(page.locator(".bubble")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".bubble")).toHaveCount(1);
  let saved = "";
  await page.route(
    "**/messages",
    async (route) => {
      saved = route.request().postData()!;
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await say(page, "tomorrow evening");
  await expect(page.locator(".AGENT")).toHaveCount(2);
  const send = async (body: string) =>
    page.evaluate(
      async ({ id, body }) =>
        (
          await fetch("/api/portal/chat/" + id + "/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Rescue": "1" },
            body,
          })
        ).status,
      { id: cases[9].id, body },
    );
  expect(await send(saved)).toBe(202);
  expect(
    await send(JSON.stringify({ ...JSON.parse(saved), text: "different" })),
  ).toBe(409);
  await expect(page.locator(".CUSTOMER")).toHaveCount(1);
  await say(page, "yes");
  await expect(page.locator(".closed")).toHaveText("Verified update");
  expect(
    (
      await db.query("select * from demo_effects where tenant=$1 and awb=$2", [
        t,
        cases[9].awb,
      ])
    ).rowCount,
  ).toBe(1);
});
