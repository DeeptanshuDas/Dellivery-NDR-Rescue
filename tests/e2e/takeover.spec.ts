import { test, expect, type Page } from "@playwright/test";
import { db, cases, t, origin, link } from "./browser";
async function enter(p: Page, x: string) {
  const m = p.getByLabel("Message", { exact: true });
  await m.fill(x);
  await m.press("Enter");
}
const effects = (i: number) =>
  db.query("select * from demo_effects where tenant=$1 and awb=$2", [
    t,
    cases[i].awb,
  ]);
test("concurrent claims, private note, human reply and explicit resume", async ({
  browser,
}) => {
  const [a, b, c] = await Promise.all([
    browser.newPage(),
    browser.newPage(),
    browser.newPage(),
  ]);
  await Promise.all([
    a.goto(await link(10, "operator", "Asha")),
    b.goto(await link(10, "operator", "Ravi")),
    c.goto(await link(10)),
  ]);
  for (const p of [a, b, c]) await expect(p.locator(".bubble")).toHaveCount(1);
  const claim = (p: Page) =>
    p.request.post(
      origin + "/api/portal/ops/cases/" + cases[10].caseId + "/claim",
      { data: { version: 0 }, headers: { "X-Rescue": "1", Origin: origin } },
    );
  const results = await Promise.all([claim(a), claim(b)]);
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const p = results[0].ok() ? a : b;
  await enter(c, "tomorrow evening");
  await expect(p.locator(".CUSTOMER")).toHaveCount(1);
  await p.getByLabel("Private note").fill("Check shipment internally");
  await p.getByText("Save note").click();
  await expect(p.locator("aside")).toContainText("Check shipment internally");
  await p.getByLabel("Customer reply").fill("I can help.");
  await p.getByText("Send reply").click();
  await expect(c.locator(".HUMAN")).toHaveText(/I can help/);
  await expect(c.locator(".AGENT")).toHaveCount(1);
  await expect(c.locator("body")).not.toContainText("internally");
  const resumed = p.waitForResponse(
    (r) => r.url().endsWith("/resume") && r.request().method() === "POST",
  );
  await p.getByText("Resume automation").click();
  expect((await resumed).status()).toBe(200);
  await expect(c.getByText("Choose a slot")).toBeVisible();
  await expect(c.locator(".AGENT")).toHaveCount(1);
  expect((await effects(10)).rowCount).toBe(0);
  await Promise.all([a.close(), b.close(), c.close()]);
});
test("proposal requires fresh customer consent and loss is reconciled on timeline", async ({
  page,
  browser,
}) => {
  const c = await browser.newPage();
  await db.query("insert into demo_faults values($1,$2,'loss')", [
    t,
    cases[13].awb,
  ]);
  await Promise.all([
    page.goto(await link(13, "operator")),
    c.goto(await link(13)),
  ]);
  await page.getByText("Claim case").click();
  await page.getByText("Propose a change").click();
  await page.getByLabel("Date", { exact: true }).selectOption("2026-12-25");
  await page.getByText("Review proposal").click();
  await page.getByText("Request confirmation").click();
  await expect(c.locator(".AGENT").last()).toContainText("2026-12-25");
  expect((await effects(13)).rowCount).toBe(0);
  await enter(c, "yes");
  await expect(c.locator(".closed")).toContainText("Verified");
  await expect(page.locator("section ol").first()).toContainText(
    "Timeout or lost response",
  );
  await expect(page.locator(".evidence")).toContainText("Verified");
  expect((await effects(13)).rowCount).toBe(1);
  await c.close();
});
test("STOP while assigned suppresses both human and automated messages", async ({
  page,
  browser,
}) => {
  const c = await browser.newPage();
  await Promise.all([
    page.goto(await link(14, "operator")),
    c.goto(await link(14)),
  ]);
  await page.getByText("Claim case").click();
  await expect(page.getByLabel("Customer reply")).toBeVisible();
  await enter(c, "STOP");
  await expect(c.locator(".closed")).toContainText("stopped");
  await expect(page.getByLabel("Customer reply")).toHaveCount(0);
  await expect.poll(async () => (await effects(14)).rowCount).toBe(1);
  await expect(c.locator(".AGENT")).toHaveCount(2);
  await c.close();
});
