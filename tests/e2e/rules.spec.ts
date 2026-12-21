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
  await expect(page.getByText("Reset every rule to the defaults, un-pause agents, and clear blocked stores, trusted stores and the monthly total?")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByText("Reset: default rules, agents un-paused, store lists and monthly total cleared")).toBeVisible();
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

test("presets fill the fields without saving; the preview re-judges the saved examples live", async ({ page }) => {
  await page.goto("/rules");
  await expect(page.locator("#rule-budget")).toHaveValue("100");
  // Plain-language summary of the saved rules.
  await expect(page.getByText(/Guardrail will block anything over/)).toContainText("$100");
  await expect(page.getByRole("button", { name: /^Balanced/ })).toHaveAttribute("aria-pressed", "true");

  const preview = page.getByRole("region", { name: /Under your saved rules|With these changes/ });
  const stamp = (id: string) => page.getByTestId(`preview-${id}`);
  await expect(stamp("01-annual-contract-adt-monitoring")).toHaveText("Block");
  await expect(stamp("02-free-trial-coursera-plus")).toHaveText("Ask me");
  await expect(stamp("03-one-time-purchase-pragprog")).toHaveText("Allow");

  // Strict preset: fields change, nothing is saved yet.
  await page.getByRole("button", { name: /^Strict/ }).click();
  await expect(page.locator("#rule-budget")).toHaveValue("50");
  await expect(page.getByRole("radio", { name: "Block" })).toBeChecked();
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save rules" })).toBeEnabled();
  await expect(preview.getByRole("heading", { name: "With these changes" })).toBeVisible();
  await expect(stamp("02-free-trial-coursera-plus")).toHaveText("Block");
  await expect(page.getByText(/Saved rules: Ask me → now Block/)).toBeVisible();
  let server = await (await page.request.get("/api/rules")).json();
  expect(server.rules.monthly_budget_usd).toBe(100);

  // Relaxed preset lets the trial through; ADT's $599 still breaks the limit.
  await page.getByRole("button", { name: /^Relaxed/ }).click();
  await expect(page.locator("#rule-budget")).toHaveValue("250");
  await expect(stamp("02-free-trial-coursera-plus")).toHaveText("Allow");
  await expect(stamp("01-annual-contract-adt-monitoring")).toHaveText("Block");

  // A typed edit drives the preview too: $20 blocks the $39.99 ebook.
  await page.locator("#rule-budget").fill("20");
  await expect(stamp("03-one-time-purchase-pragprog")).toHaveText("Block");
  await expect(page.getByText(/Guardrail will block anything over/)).toContainText("$20");

  // Slider and number box stay in sync.
  await expect(page.locator("#rule-budget-range")).toHaveValue("20");

  // Discard restores the saved rules; still nothing written.
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.locator("#rule-budget")).toHaveValue("100");
  await expect(page.getByText("All changes saved")).toBeVisible();
  server = await (await page.request.get("/api/rules")).json();
  expect(server.rules.monthly_budget_usd).toBe(100);

  // A preset still needs Save, and Save persists it.
  await page.getByRole("button", { name: /^Strict/ }).click();
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("Rules saved — every new check uses them")).toBeVisible();
  server = await (await page.request.get("/api/rules")).json();
  expect(server.rules).toMatchObject({ monthly_budget_usd: 50, allow_subscriptions: "block" });
});

test("invalid values show an error and are not saved", async ({ page }) => {
  await page.goto("/rules");
  await page.locator("#rule-fees").fill("150");
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("Enter a percentage from 0 to 100.")).toBeVisible();
  await expect(page.locator("#rule-fees")).toHaveAttribute("aria-invalid", "true");
  const server = await (await page.request.get("/api/rules")).json();
  expect(server.rules.max_added_fees_percent).toBe(10);
});
