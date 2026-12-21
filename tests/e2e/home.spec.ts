// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { CHIPS, chipName, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetServer(request);
});

test("home loads with hero, checker, replay and example cards", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Guardrail/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your money rules, enforced on every AI agent."
  );
  await expect(page.getByRole("form", { name: "Check a purchase" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Page URL" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Paste text" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check before I pay" })).toBeEnabled();
  for (const title of Object.values(CHIPS)) {
    const chip = page.getByRole("button", { name: chipName(title) });
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("See the check");
  }
  // The checkpoint scene is labelled as a replay of a real check.
  await expect(page.getByRole("figure", { name: /Replay of a real check/ })).toBeVisible();
  // No "key missing" banner when .env.local is configured.
  await expect(page.getByText("Guardrail isn't connected to its AI model yet")).toHaveCount(0);
});

test("ADT example chip → BLOCK with at least one verified quote", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  await expect(card.getByText("Cleared by your rules")).toHaveCount(0);
  // The model may read the $599 as due today (over the per-purchase limit) or the plan as a
  // 36-month lock-in with early cancel fees; either is a correct reason to block.
  await expect(
    card.getByText(/locks you in for 36 months|above your spending limit|early cancel|over your limit/i).first()
  ).toBeVisible();
  await expect(card.getByText(/Rules fired: /)).toBeVisible();
  // At least one quote the code verified against the ADT page text.
  await expect(card.locator("blockquote").first()).toBeVisible();
  await expect(card.getByRole("heading", { name: "The price you see vs the first-year cost" })).toBeVisible();
  await expect(card.getByText("$49.99/mo").first()).toBeVisible();
});

test("Coursera example chip → ASK ME with evidence quotes and costs", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.coursera, /^Ask me$/);
  await expect(card.getByText(/recurring subscription/i).first()).toBeVisible();
  await expect(card.getByText(/Free trial converts to paid/i).first()).toBeVisible();
  await expect(card.locator("blockquote", { hasText: /7-day free trial/i }).first()).toBeVisible();
  await expect(card.getByText("$59.00/mo").first()).toBeVisible();
  await expect(card.getByText("$708.00").first()).toBeVisible();
  await expect(card.getByRole("button", { name: "Download trial reminder (.ics)" })).toBeVisible();
});

test("PragProg example chip → ALLOW with no blocking reasons and evidence quote", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.pragprog, /^Allow$/);
  await expect(card.getByText("Cleared by your rules")).toBeVisible();
  // No Block/Ask reasons — only the fine-print note, with its quote from the page.
  await expect(card.getByText("Block", { exact: true })).toHaveCount(0);
  await expect(card.getByText("Ask", { exact: true })).toHaveCount(0);
  await expect(card.getByRole("heading", { name: /What Guardrail found \(\d+\)/ })).toBeVisible();
  await expect(
    card.locator("blockquote", { hasText: /not eligible for any sales, coupons, or other discounts/i })
  ).toBeVisible();
  await expect(card.getByText("$39.99").first()).toBeVisible();
  await expect(card.getByText("One-time purchase")).toBeVisible();
  // No .ics reminder or override for a one-time ALLOW.
  await expect(card.getByRole("button", { name: "Download trial reminder (.ics)" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Approve anyway" })).toHaveCount(0);
});

test("at 1440x900 the checker is usable above the fold, and the verdict clears the sticky nav with its first-year breakdown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  // Above the fold: URL field and the main button sit inside the first 900px.
  for (const loc of [page.locator("#check-url"), page.getByRole("button", { name: "Check before I pay" })]) {
    const box = await loc.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);
  }
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  // First-year breakdown (costs.first_year_breakdown) is visible in the card.
  const firstYear = card.locator("dl > div").nth(2);
  await expect(firstYear).toContainText("First-year total");
  // "$599.00 today + 11 × $49.99" or "12 × $49.99 + $599.00 …": the model may read the $599 as due
  // today or as an added purchase, and both are legitimate, so only the parts are checked.
  await expect(firstYear).toContainText("$599.00");
  await expect(firstYear).toContainText(/1[12] × \$49\.99/);
  // Scrolling the result into view leaves the verdict heading below the sticky nav.
  const { headingTop, navBottom } = await page.evaluate(() => {
    document.querySelector(".result-anchor")?.scrollIntoView();
    const nav = document.querySelector("header.sticky");
    return {
      headingTop: document.getElementById("verdict-title")!.getBoundingClientRect().top,
      navBottom: nav ? nav.getBoundingClientRect().bottom : 0,
    };
  });
  expect(headingTop).toBeGreaterThanOrEqual(navBottom);
});

test("empty URL shows an inline error next to the form", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Check before I pay" }).click();
  await expect(
    page.getByRole("form", { name: "Check a purchase" }).getByRole("alert")
  ).toHaveText("Enter the address of a pricing or checkout page.");
});
