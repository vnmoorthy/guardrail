// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { expect, test } from "@playwright/test";
import { resetServer } from "./helpers";

test.afterAll(async ({ request }) => {
  await resetServer(request);
});

// Spending controls on the Rules page. No model calls; run on an isolated copy.
test("pause, blocked store and monthly total save and show their state", async ({ page, request }) => {
  await page.goto("/rules");
  const pause = page.getByRole("switch", { name: "Pause agent buying" });
  if ((await pause.getAttribute("aria-checked")) === "true") await pause.click();
  await expect(page.getByText("Agents can buy within your rules")).toBeVisible();
  await pause.click();
  await expect(page.getByText("Agent purchases are paused", { exact: true })).toBeVisible();

  const box = page.getByLabel("Add to blocked stores");
  await box.fill("https://shop.adt.com/plans");
  await box.press("Enter");
  const remove = page.getByRole("button", { name: "Remove adt.com from blocked stores" });
  await expect(remove).toBeVisible();

  await page.getByRole("switch", { name: "Monthly total" }).click();
  await page.getByLabel("Monthly total in US dollars").fill("100");
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();

  const { rules } = await (await request.get("/api/rules")).json();
  expect(rules).toMatchObject({ agent_purchases_paused: true, blocked_stores: ["adt.com"], monthly_total_usd: 100 });

  // A blocked store is a Block without reading the page.
  // Sent as the web app: a request with no app Origin counts as an agent and is stopped by the pause alone.
  const origin = new URL(page.url()).origin;
  const check = await (
    await request.post("/api/check", { headers: { origin }, data: { url: "https://www.adt.com/x" } })
  ).json();
  expect(check.decision).toBe("BLOCK");
  expect(check.reasons.map((r) => r.rule)).toContain("blocked_stores");

  // Undo everything (the app is the owner).
  await remove.click();
  await pause.click();
  await page.getByRole("switch", { name: "Monthly total" }).click();
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
});

test("activity shows confirmed this month and I bought this / undo", async ({ page }) => {
  await page.goto("/activity");
  const list = page.getByRole("list", { name: "Activity entries" }).getByRole("listitem");
  test.skip((await list.count()) === 0, "needs at least one check in the log");
  await expect(page.getByText("Confirmed this month")).toBeVisible();
  const row = list.filter({ hasNotText: "Approved" }).first();
  await row.locator("button[aria-expanded]").click();
  await row.getByRole("button", { name: "I bought this" }).click();
  await expect(row.getByRole("button", { name: "Undo “I bought this”" })).toBeVisible();
  await expect(row.getByText("Bought", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Undo “I bought this”" }).click();
  await expect(row.getByRole("button", { name: "I bought this" })).toBeVisible();
});
