import { test, expect } from "@playwright/test";
import { link } from "./browser";
test("customer markup stays text and masked operator snapshot excludes personal details", async ({
  page,
  browser,
}) => {
  const ops = await browser.newPage();
  try {
    const response = await page.goto(await link(7));
    expect(response?.headers()["content-security-policy"]).toContain(
      "object-src 'none'",
    );
    const input = page.getByLabel("Message", { exact: true });
    const raw = "<img src=x onerror=alert(1)> PrivateCanary 9876543210";
    await input.fill(raw);
    await input.press("Enter");
    await expect(page.locator(".CUSTOMER").last()).toContainText(
      "PrivateCanary",
    );
    await expect(page.locator(".CUSTOMER img")).toHaveCount(0);
    const snapshot = ops.waitForResponse(
      (r) => r.url().includes("/api/portal/ops/cases/") && r.status() === 200,
    );
    await ops.goto(await link(7, "viewer"));
    const result = await snapshot;
    expect(result.headers()["cache-control"]).toContain("no-store");
    expect(await result.text()).not.toMatch(/PrivateCanary|9876543210|onerror/);
  } finally {
    await ops.close();
  }
});
