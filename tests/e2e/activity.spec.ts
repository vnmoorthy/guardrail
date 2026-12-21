// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { CHIPS, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetServer(request);
});
test.afterAll(async ({ request }) => {
  await resetServer(request);
});

test("activity shows checks, filters by decision and override, and clears", async ({ page }) => {
  // Produce one ALLOW, one BLOCK and one override.
  await page.goto("/");
  await runChip(page, CHIPS.pragprog, /^Allow$/);
  const blockCard = await runChip(page, CHIPS.adt, /^Block$/);
  await blockCard.getByRole("button", { name: "Approve anyway" }).click();
  await expect(blockCard.getByRole("button", { name: "Approved anyway ✓" })).toBeDisabled();

  const logged = (await (await page.request.get("/api/log")).json()).entries;
  expect(logged.map((e) => `${e.kind}:${e.decision}:${e.site}`)).toHaveLength(3);

  await page.goto("/activity");
  const list = page.getByRole("list", { name: "Activity entries" }).getByRole("listitem");
  await expect(list).toHaveCount(3);
  await expect(page.getByText(/pragprog\.com/)).toBeVisible();
  await expect(page.getByText(/adt\.com/).first()).toBeVisible();
  await expect(page.getByText(/You went ahead despite Block/i)).toBeVisible();
  await expect(list.getByText(/^Web/).first()).toBeVisible();

  // Summary tiles come from the real log: 2 checks, 1 blocked, 0 asked, 1 approved anyway.
  const summary = page.locator("dl[aria-label='Summary']");
  await expect(summary).toContainText(/Checks\s*2/);
  await expect(summary).toContainText(/Blocked\s*1/);
  await expect(summary).toContainText(/Asked you\s*0/);
  await expect(summary).toContainText(/Approved anyway\s*1/);
  await expect(summary).not.toContainText(/saved/i);

  // Search narrows by site, request or reason.
  const search = page.getByRole("searchbox", { name: "Search activity" });
  await search.fill("pragprog");
  await expect(list).toHaveCount(1);
  await search.fill("no-such-merchant");
  await expect(page.getByText("Nothing matches this filter")).toBeVisible();
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(search).toHaveValue("");
  await expect(list).toHaveCount(3);

  // Source filter: nothing came from an AI agent in this test.
  const sourceSel = page.getByRole("combobox", { name: "Filter by source" });
  await sourceSel.selectOption("mcp");
  await expect(page.getByText("Nothing matches this filter")).toBeVisible();
  await sourceSel.selectOption("web");
  await expect(list).toHaveCount(3);
  await sourceSel.selectOption("any");

  // Rows expand to show the detail.
  const firstRow = list.first().getByRole("button").first();
  await expect(firstRow).toHaveAttribute("aria-expanded", "false");
  await firstRow.click();
  await expect(firstRow).toHaveAttribute("aria-expanded", "true");
  await expect(list.first().getByText("Asked to", { exact: true })).toBeVisible();
  await firstRow.click();
  await expect(firstRow).toHaveAttribute("aria-expanded", "false");

  // Filter: Block shows only the check (not the override).
  await page.getByRole("button", { name: /^Block/ }).click();
  await expect(page.getByRole("button", { name: /^Block/ })).toHaveAttribute("aria-pressed", "true");
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText("adt.com");
  await expect(list.first()).toContainText("Block");

  // Filter: Allow shows only PragProg.
  await page.getByRole("button", { name: /^Allow/ }).click();
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText("pragprog.com");
  await expect(list.first()).toContainText("$39.99");

  // Filter: Approved anyway shows the override entry.
  await page.getByRole("button", { name: /^Approved anyway/ }).click();
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText("Approved");
  await expect(list.first()).toContainText("adt.com");

  // Filter: Ask me is empty and explains itself.
  await page.getByRole("button", { name: /^Ask me/ }).click();
  await expect(page.getByText("Nothing matches this filter")).toBeVisible();

  // Back to All.
  await page.getByRole("button", { name: /^All\s*\d*$/ }).click();
  await expect(list).toHaveCount(3);

  // Clear log (two-step confirm).
  await page.getByRole("button", { name: "Clear log", exact: true }).click();
  await expect(page.getByText(/Delete all 3 entries\?/)).toBeVisible();
  await page.locator("button.btn-danger", { hasText: "Clear log" }).click();
  await expect(page.getByText("Activity log cleared")).toBeVisible();
  await expect(page.getByText("No checks yet")).toBeVisible();
  await expect(page.locator("#main").getByRole("link", { name: "Connect an agent" })).toHaveAttribute("href", "/connect");
  await expect(page.locator("#main").getByRole("link", { name: "Check a page" })).toBeVisible();

  // Server log is empty too.
  const json = await (await page.request.get("/api/log")).json();
  expect(json.entries).toHaveLength(0);
});
