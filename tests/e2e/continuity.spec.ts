import { test, expect } from "@playwright/test";
import { db, link, cases, t, origin } from "./browser";

test("polling fallback with disabled SSE reflects persisted changes without a duplicate", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "EventSource", { value: undefined }),
  );
  const c = await browser.newPage();
  await Promise.all([
    page.goto(await link(2, "viewer")),
    c.goto(await link(2)),
  ]);
  await expect(page.locator(".bubble")).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText("Polling");
  const field = c.getByLabel("Message", { exact: true });
  await field.fill("Please help");
  await field.press("Enter");
  await expect(page.locator(".CUSTOMER")).toHaveCount(1);
  await expect(page.locator(".AGENT")).toHaveCount(2);
  await c.close();
});
test("supervisor transfer fences stale operator and scoped message retry", async ({
  page,
  browser,
}) => {
  const b = await browser.newPage();
  await Promise.all([
    page.goto(await link(22, "operator", "Asha")),
    b.goto(await link(22, "supervisor", "Ravi")),
  ]);
  await page.getByText("Claim case").click();
  await expect(page.getByLabel("Customer reply")).toBeVisible();
  const path =
    origin + "/api/portal/ops/cases/" + cases[22].caseId + "/messages";
  const data = {
    version: 1,
    text: "Let me check.",
    clientMessageId: crypto.randomUUID(),
  };
  const send = (text: string) =>
    page.request.post(path, {
      data: { ...data, text },
      headers: { Origin: origin, "X-Rescue": "1" },
    });
  expect((await send(data.text)).status()).toBe(200);
  expect((await send(data.text)).status()).toBe(200);
  expect((await send("Changed")).status()).toBe(409);
  await b.getByText("Transfer to me").click();
  await expect(b.getByLabel("Customer reply")).toBeVisible();
  expect((await send(data.text)).status()).toBe(409);
  expect(
    (
      await db.query(
        `select id from "Message" where tenant=$1 and conversation=$2 and direction='HUMAN'`,
        [t, cases[22].id],
      )
    ).rowCount,
  ).toBe(1);
  await b.close();
});
