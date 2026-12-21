// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { CHIPS, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetServer(request);
});
test.afterAll(async ({ request }) => {
  await resetServer(request);
});

test("a failed rule shows your limit, this page and a Change rule link", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  // Which ADT rules fire varies a little with the model (the 36-month reason is sometimes missing),
  // so check the shape on whichever failed rule comes first.
  const limit = card.getByTestId("rule-limit").first();
  await expect(limit).toContainText(/^Your limit .+·.+Change rule/);
  await expect(limit.getByRole("link", { name: /Change rule/ })).toHaveAttribute("href", /^\/rules#rule-/);
  // Money is final at once: no "×" ratio, and the first-year line is a sentence.
  await expect(card).not.toContainText(/About \d+×/);
  await expect(card).toContainText(/on the page\. \$[\d,.]+ in the first year/);
});

test("Don't buy is recorded in the log; I bought this after Allow", async ({ page }) => {
  await page.goto("/");
  const block = await runChip(page, CHIPS.adt, /^Block$/);
  await block.getByRole("button", { name: "Don’t buy" }).click();
  await expect(block.getByRole("button", { name: "Not buying ✓" })).toBeDisabled();
  await expect(block.getByRole("button", { name: "Approve anyway" })).toHaveCount(0);

  const allow = await runChip(page, CHIPS.pragprog, /^Allow$/);
  await allow.getByRole("button", { name: "I bought this" }).click();
  await expect(allow.getByRole("button", { name: "Bought ✓" })).toBeDisabled();

  const entries = (await (await page.request.get("/api/log")).json()).entries;
  expect(entries.find((e) => e.site?.includes("adt.com")).declined_at).toBeTruthy();
  expect(entries.find((e) => e.site?.includes("pragprog.com")).purchased_at).toBeTruthy();
});

test("Activity lists undecided Ask-me items first with Don't buy and Approve anyway", async ({ page }) => {
  await page.goto("/");
  await runChip(page, CHIPS.coursera, /^Ask me$/);
  await runChip(page, CHIPS.adt, /^Block$/);

  await page.goto("/activity");
  const rows = page.getByRole("list", { name: "Activity entries" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  // Coursera was checked first but waits for a decision, so it comes first.
  await expect(rows.first()).toContainText("coursera.org");
  const decide = rows.first().getByRole("group", { name: /Decide on/ });
  await expect(decide).toContainText("Waiting for you");

  await decide.getByRole("button", { name: "Don’t buy" }).click();
  await expect(page.getByText("Recorded: you decided not to buy this")).toBeVisible();
  await expect(rows.first().getByRole("group", { name: /Decide on/ })).toHaveCount(0);
  await expect(page.getByText("Not buying", { exact: true })).toBeVisible();
  await expect(page.getByText(/never keeps the page text/)).toBeVisible();
});
