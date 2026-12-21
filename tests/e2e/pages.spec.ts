// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { test, expect } from "@playwright/test";
import { resetServer } from "./helpers";

test.beforeEach(async ({ page, request }) => {
  await resetServer(request);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
});

test("connect page shows status and every copy button copies its block", async ({ page }) => {
  await page.goto("/connect");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect your agents");
  // Health card resolves.
  await expect(page.getByText("Running · v")).toBeVisible();
  await expect(page.getByText("Fireworks API key")).toBeVisible();

  // Each surface has its own tab; the test prompt sits under the Claude tabs.
  const blocks: { tab: string; label: string; expect: RegExp }[] = [
    { tab: "Claude Code", label: "Terminal", expect: /claude mcp add guardrail -- .*mcp\/server\.ts/ },
    { tab: "Claude Code", label: "Test prompt", expect: /^Start the Coursera Plus free trial for me\. The page is https:\/\/www\.coursera\.org\/courseraplus/ },
    { tab: "Claude Desktop", label: "claude_desktop_config.json", expect: /"mcpServers"[\s\S]*"guardrail"[\s\S]*server\.ts"/ },
    { tab: "Chrome extension", label: "Extension folder", expect: /extension$/ },
  ];
  for (const b of blocks) {
    const tab = page.getByRole("tab", { name: b.tab });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const btn = page.getByRole("button", { name: `Copy ${b.label}`, exact: true });
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(btn).toHaveText("Copied ✓");
    await expect(page.getByText(`${b.label} copied`)).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toMatch(b.expect);
  }
  // Deep links open the matching tab; the live panel waits for a first check.
  await page.goto("/connect#extension");
  await expect(page.getByRole("tab", { name: "Chrome extension" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/Waiting for a check from the Chrome extension/)).toBeVisible();
});

test("404 page renders for an unknown route with working links", async ({ page }) => {
  const res = await page.goto("/this-page-does-not-exist");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("404", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
  const main = page.locator("#main");
  await expect(main.getByRole("link", { name: "Your rules" })).toHaveAttribute("href", "/rules");
  await expect(main.getByRole("link", { name: "Activity" })).toHaveAttribute("href", "/activity");
  await main.getByRole("link", { name: "Check a page" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your money rules");
});

test.describe("mobile 390px layout", () => {
  // Plain viewport (no isMobile emulation) so window.innerWidth is the true 390px width.
  test.use({ viewport: { width: 390, height: 844 } });

  for (const path of ["/rules", "/activity", "/connect", "/no-such-page"]) {
    test(`${path} has no horizontal scroll at 390px`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      // Let the client components (rules form, activity log, health card) render.
      await page.waitForTimeout(800);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, `document scrollWidth ${scrollWidth} > viewport ${innerWidth}`).toBeLessThanOrEqual(
        innerWidth
      );
    });
  }

  // Example cards, the checkpoint replay and the verdict card all fit 390px.
  test("/ has no horizontal scroll at 390px", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });

  test("home checker works on mobile: chip → verdict card fits the viewport", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Pragmatic Programmer.*see the check/ }).click();
    const card = page.locator("article[aria-labelledby='verdict-title']");
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(/^Allow$/);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    const box = await card.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(innerWidth + 1);
  });
});
