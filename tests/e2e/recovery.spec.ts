import { test, expect, type Page } from "@playwright/test";
import { db, cases, t, origin, link } from "./browser";
import { readFileSync } from "node:fs";

async function send(p: Page, text: string) {
  const field = p.getByLabel("Message", { exact: true });
  await field.fill(text);
  await field.press("Enter");
}
async function fault(i: number, mode: string) {
  await db.query(
    "insert into demo_faults values($1,$2,$3) on conflict(tenant,awb) do update set mode=excluded.mode",
    [t, cases[i].awb, mode],
  );
}
async function effects(i: number) {
  return (
    await db.query(
      "select kind from demo_effects where tenant=$1 and awb=$2 order by created",
      [t, cases[i].awb],
    )
  ).rows.map((x) => x.kind);
}
test("expired IST morning and partial address update stay unconfirmed", async ({
  page,
}) => {
  await page.goto(await link(12));
  await send(page, "today morning");
  await expect(page.locator(".AGENT")).toHaveCount(2);
  await expect(page.getByText("Choose a slot")).toBeVisible();
  await page.getByText("Choose a slot").click();
  await page.getByRole("button", { name: /24 Dec/ }).click();
  await expect(page.getByRole("button", { name: "morning" })).toHaveCount(0);
  await page.getByLabel("Close options").click();
  await fault(12, "reject");
  await send(
    page,
    "Address: 22 Test Street, landmark Tower, City, 110001; tomorrow morning",
  );
  await expect(page.locator(".AGENT").last()).toContainText("Tower");
  await send(page, "yes");
  await expect(page.locator("header")).toContainText("Delivery unconfirmed");
  expect(await effects(12)).toEqual(["address"]);
});
test("operator races another claimant during generation, viewer cannot write", async ({
  browser,
}) => {
  const [c, a, b, v] = await Promise.all(
    Array.from({ length: 4 }, () => browser.newPage()),
  );
  await Promise.all([
    c.goto(await link(15)),
    a.goto(await link(15, "operator", "Asha")),
    b.goto(await link(15, "operator", "Ravi")),
    v.goto(await link(15, "viewer", "Asha")),
  ]);
  for (const p of [c, a, b, v])
    await expect(p.locator(".bubble")).toHaveCount(1);
  const claim = (p: Page) =>
    p.request.post(
      origin + "/api/portal/ops/cases/" + cases[15].caseId + "/claim",
      { data: { version: 0 }, headers: { "X-Rescue": "1", Origin: origin } },
    );
  expect((await claim(v)).status()).toBe(403);
  await fault(15, "pause");
  try {
    await send(c, "tomorrow evening");
    await expect(c.getByText(/is typing/)).toBeVisible();
    expect(
      (await Promise.all([claim(a), claim(b)])).map((x) => x.status()).sort(),
    ).toEqual([200, 409]);
  } finally {
    await fault(15, "ok");
  }
  await expect(c.locator("header")).toContainText("Support team");
  await c.reload();
  await expect(c.locator(".AGENT")).toHaveCount(1);
  await expect(v.getByLabel("Customer reply")).toHaveCount(0);
  expect(await effects(15)).toEqual([]);
  await Promise.all([c, a, b, v].map((p) => p.close()));
});
test("takeover during provider uncertainty fences writes while reconciliation proceeds", async ({
  page,
  browser,
}) => {
  const c = await browser.newPage();
  await fault(16, "hold");
  await Promise.all([
    c.goto(await link(16)),
    page.goto(await link(16, "operator")),
  ]);
  await send(c, "tomorrow morning");
  await expect(c.locator(".AGENT").last()).toContainText("2026-12-25");
  await send(c, "yes");
  await expect
    .poll(() => effects(16), { intervals: [80, 120, 150] })
    .toEqual(["reattempt"]);
  await page.getByText("Claim case").click();
  await expect(page.getByText("Resume automation")).toBeDisabled();
  await expect(page.getByText("Propose a change")).toHaveCount(0);
  await fault(16, "ok");
  await expect(page.locator(".evidence")).toContainText("Verified evidence");
  await expect(c.locator(".AGENT")).toHaveCount(2);
  expect(await effects(16)).toEqual(["reattempt"]);
  await c.close();
});
test("worker exit after provider commit recovers once across both contexts", async ({
  page,
  browser,
}) => {
  const c = await browser.newPage();
  const pid = () => readFileSync("data/reports/demo-worker.txt", "utf8");
  const before = pid();
  await fault(20, "restart");
  await Promise.all([
    c.goto(await link(20)),
    page.goto(await link(20, "operator")),
  ]);
  await send(c, "tomorrow morning");
  await expect(c.locator(".AGENT").last()).toContainText("2026-12-25");
  await send(c, "yes");
  await expect.poll(pid).not.toBe(before);
  await expect(c.locator(".closed")).toHaveText("Verified update");
  await c.reload();
  await expect(c.locator(".AGENT")).toHaveCount(3);
  await expect(page.locator(".evidence")).toContainText("Verified evidence");
  await expect(page.locator("section ol").first()).toContainText("Unknown");
  expect(await effects(20)).toEqual(["reattempt"]);
  const requests = await db.query(
    "select * from demo_requests where tenant=$1 and awb=$2",
    [t, cases[20].awb],
  );
  expect(requests.rowCount).toBe(1);
  console.log(
    "restart POSTs",
    requests.rowCount,
    "effects",
    (await effects(20)).length,
  );
  await c.close();
});
test("one localized reminder persists and STOP cancels the observation job", async ({
  page,
}) => {
  await page.goto(await link(19));
  await expect(page.locator(".bubble")).toHaveCount(1);
  await db.query(
    `update "Job" set available=now() where tenant=$1 and ref=$2 and kind='reminder'`,
    [t, cases[19].id],
  );
  await expect(page.locator(".AGENT")).toHaveCount(2);
  await expect(page.locator(".AGENT").last()).toContainText(
    /\p{Script=Tamil}/u,
  );
  await page.reload();
  await expect(page.locator(".AGENT")).toHaveCount(2);
  await send(page, "STOP");
  await expect.poll(() => effects(19)).toEqual(["opt-out"]);
  expect(
    (
      await db.query(
        `select status from "Job" where tenant=$1 and ref=$2 and kind='silence'`,
        [t, cases[19].id],
      )
    ).rows[0].status,
  ).toBe("CANCELLED");
});
