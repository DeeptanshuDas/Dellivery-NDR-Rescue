import { createHash, randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import { db, t, link, origin, cases } from "./browser";
test("expired invite, wrong chat, CSRF, revoked and foreign audience", async ({
  page,
}) => {
  const other = crypto.randomUUID();
  const token = randomBytes(32).toString("hex");
  await db.query(
    "insert into \"Tenant\"(id,credential,environment) values($1,'test','demo')",
    [other],
  );
  await db.query(
    `insert into "PortalGrant"(id,tenant,role,actor,purpose,expires) values($1,$2,'operator','Elsewhere','session',now()+interval '1 minute')`,
    [createHash("sha256").update(token).digest("hex"), other],
  );
  const denied = await page.request.get(origin + "/api/portal/ops/events", {
    headers: { Cookie: "rescue_ops=" + token },
  });
  expect(denied.status()).toBe(401);
  expect(await denied.json()).toEqual({ error: "ACCESS" });
  await page.goto(await link(1, "customer", "customer", -1));
  await expect(page.getByText(/unavailable or expired/)).toBeVisible();
  await page.goto(await link(1));
  await expect(page.locator(".bubble")).toHaveCount(1);
  const endpoint = origin + "/api/portal";
  for (const path of [
    "/chat/" + cases[2].id,
    "/chat/" + cases[2].id + "/events",
    "/ops/events",
    "/ops/cases/" + cases[1].caseId,
  ]) {
    const res = await page.request.get(endpoint + path);
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: "ACCESS" });
  }
  expect(
    (
      await page.request.post(endpoint + "/chat/" + cases[1].id + "/messages", {
        data: {},
      })
    ).status(),
  ).toBe(403);
  await db.query(
    "update \"PortalGrant\" set revoked=now() where tenant=$1 and conversation=$2 and purpose='session'",
    [t, cases[1].id],
  );
  await expect(page.getByText(/unavailable or expired/)).toBeVisible();
});
