// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { CHIPS, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetServer(request);
});

test("home loads with hero, checker and example chips", async ({ page }) => {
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
    await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  }
  // No "key missing" banner when .env.local is configured.
  await expect(page.getByText("Guardrail isn't connected to its AI model yet")).toHaveCount(0);
});

test("ADT example chip → BLOCK with evidence quotes", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  await expect(card.getByText("Cleared by your rules")).toHaveCount(0);
  // Reasons + verified quotes from the ADT page text.
  await expect(card.getByText(/locks you in for 36 months/i)).toBeVisible();
  await expect(card.getByText(/Early cancel fees apply/i).first()).toBeVisible();
  await expect(card.locator("blockquote", { hasText: /Early cancel fees apply/i })).toBeVisible();
  await expect(
    card.locator("blockquote", { hasText: /36 mo\. pro monitoring plan/i }).first()
  ).toBeVisible();
  await expect(card.getByText(/Recurring/)).toBeVisible();
  await expect(card.getByText("$49.99/mo")).toBeVisible();
});

test("Coursera example chip → ASK ME with evidence quotes and costs", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.coursera, /^Ask me$/);
  await expect(card.getByText(/recurring subscription/i).first()).toBeVisible();
  await expect(card.getByText(/Free trial converts to paid/i)).toBeVisible();
  await expect(card.locator("blockquote", { hasText: /7-day free trial/i }).first()).toBeVisible();
  await expect(card.getByText("$59.00/mo")).toBeVisible();
  await expect(card.getByText("$708.00")).toBeVisible();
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

test("verdict header clears the sticky nav when scrolled into view, and first-year total shows its breakdown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  // First-year breakdown (costs.first_year_breakdown) is visible in the card.
  const firstYear = card.locator("dl > div").nth(2);
  await expect(firstYear).toContainText("First-year total");
  await expect(firstYear).toContainText(/\$\d/);
  await expect(firstYear).toContainText(/\$599\.00 today \+ 11 × \$49\.99/);
  // Scrolling the result into view leaves the verdict heading below the sticky nav.
  const { headingTop, navBottom } = await page.evaluate(() => {
    const wrap = document.querySelector(".scroll-mt-24");
    wrap?.scrollIntoView();
    const nav = document.querySelector("header.sticky");
    return {
      headingTop: document.getElementById("verdict-title")!.getBoundingClientRect().top,
      navBottom: nav ? nav.getBoundingClientRect().bottom : 0,
    };
  });
  expect(headingTop).toBeGreaterThanOrEqual(navBottom);
  // At 1440px the hero column is sticky beside the long verdict.
  const pos = await page.evaluate(
    () => getComputedStyle(document.querySelector("section.grid > div:first-child")!).position
  );
  expect(pos).toBe("sticky");
});
