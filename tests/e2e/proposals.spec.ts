import { test, expect } from "@playwright/test";
import { cases, t, db, link } from "./browser";

for (const [i, kind] of [
  [23, "payment-mode"],
  [1, "rto"],
  [17, "address"],
] as const) {
  test(
    "operator " + kind + " is a proposal until customer confirmation",
    async ({ browser, page }) => {
      const c = await browser.newPage();
      await Promise.all([
        page.goto(await link(i, "operator")),
        c.goto(await link(i)),
      ]);
      await page.getByText("Claim case").click();
      await page.getByText("Propose a change").click();
      await page.getByLabel("Change", { exact: true }).selectOption(kind);
      if (kind === "address") {
        for (const [field, value] of Object.entries({
          street: "22 Test Street",
          landmark: "Tower",
          city: "City",
          pin: "110001",
        }))
          await page.getByLabel(new RegExp("^" + field + "$", "i")).fill(value);
      }
      await page.getByText("Review proposal").click();
      await page.getByText("Request confirmation").click();
      await expect(c.locator(".AGENT")).toHaveCount(2);
      const effects = async () =>
        (
          await db.query(
            "select kind from demo_effects where tenant=$1 and awb=$2",
            [t, cases[i].awb],
          )
        ).rows;
      expect(await effects()).toEqual([]);
      const field = c.getByLabel("Message", { exact: true });
      await field.fill("yes");
      await field.press("Enter");
      await expect.poll(effects).toEqual([{ kind }]);
      await expect(page.locator(".evidence")).toContainText(
        "Verified evidence",
      );
      await expect(c.locator(".AGENT")).toHaveCount(3);
      if (kind === "address") {
        await expect(c.getByText("Choose a slot")).toBeVisible();
        await expect(page.locator(".thread")).not.toContainText("110001");
      }
      await c.close();
    },
  );
}
