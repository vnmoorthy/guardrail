// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { CHIPS, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetServer(request);
});
test.afterAll(async ({ request }) => {
  await resetServer(request);
});

test("editing the spending limit and saving flips PragProg ALLOW → BLOCK; reset restores ALLOW", async ({
  page,
}) => {
  // Baseline: defaults give ALLOW for the $39.99 ebook.
  await page.goto("/");
  await runChip(page, CHIPS.pragprog, /^Allow$/);

  // Edit the rule: spending limit $20 per purchase.
  await page.goto("/rules");
  const budget = page.locator("#rule-budget");
  await expect(budget).toHaveValue("100");
  await budget.fill("20");
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("Rules saved — every new check uses them")).toBeVisible();
  await expect(page.getByText("All changes saved")).toBeVisible();
  // Persisted on the server.
  const saved = await (await page.request.get("/api/rules")).json();
  expect(saved.rules.monthly_budget_usd).toBe(20);

  // Same page now blocks.
  await page.goto("/");
  const blocked = await runChip(page, CHIPS.pragprog, /^Block$/);
  await expect(blocked.getByText(/spending limit|more than your limit|\$20/i).first()).toBeVisible();

  // Reset to defaults on the rules page.
  await page.goto("/rules");
  await expect(page.locator("#rule-budget")).toHaveValue("20");
  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.getByText("Reset every rule?")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByText("Rules reset to the defaults")).toBeVisible();
  await expect(page.locator("#rule-budget")).toHaveValue("100");
  const reset = await (await page.request.get("/api/rules")).json();
  expect(reset.rules.monthly_budget_usd).toBe(100);

  // Verdict is ALLOW again.
  await page.goto("/");
  await runChip(page, CHIPS.pragprog, /^Allow$/);
});

test("commitment field says 'month' for 1 and 'months' for more", async ({ page }) => {
  await page.goto("/rules");
  const input = page.locator("#rule-commitment");
  await expect(input).toBeVisible();
  await input.fill("1");
  await expect(page.getByText(/^month$/).first()).toBeVisible();
  await input.fill("12");
  await expect(page.getByText(/^months$/).first()).toBeVisible();
});
