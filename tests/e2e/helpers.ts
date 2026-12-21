// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { expect, type Page, type APIRequestContext } from "@playwright/test";

export const CHIPS = {
  adt: "ADT Pro Install monitoring plans",
  coursera: "Coursera Plus pricing",
  pragprog: "The Pragmatic Programmer, 20th Anniversary Edition (ebook)",
} as const;

/** Example cards are named "<title> — see the check"; match on the title. */
export function chipName(title: string): RegExp {
  return new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — see the check$`);
}

/**
 * Put the server back to default rules and an empty activity log. These are
 * owner actions, so the requests carry the app's own Origin (same-origin), like
 * the web app's Rules and Activity pages do.
 */
export async function resetServer(request: APIRequestContext) {
  const origin = new URL((await request.get("/api/health")).url()).origin;
  const headers = { origin, "content-type": "application/json" };
  const rules = await request.post("/api/rules/reset", { headers, data: {} });
  expect(rules.ok(), `reset rules: HTTP ${rules.status()}`).toBeTruthy();
  const log = await request.delete("/api/log", { headers, data: {} });
  expect(log.ok(), `clear log: HTTP ${log.status()}`).toBeTruthy();
  // Reset keeps the spending controls, so undo what a failed controls test may have left behind.
  const pause = await request.post("/api/rules/pause", { headers, data: { paused: false } });
  expect(pause.ok(), `unpause: HTTP ${pause.status()}`).toBeTruthy();
  const { rules: now } = await (await request.get("/api/rules")).json();
  for (const list of ["blocked", "trusted"] as const) {
    for (const store of now[`${list}_stores`] ?? []) {
      const r = await request.post("/api/rules/stores", { headers, data: { list, action: "remove", store } });
      expect(r.ok(), `remove ${store}: HTTP ${r.status()}`).toBeTruthy();
    }
  }
}

/**
 * Click an example chip and wait for its verdict card to render.
 *
 * The checker calls the live Fireworks model. Under load it occasionally answers
 * HTTP 502 ("The AI model didn't answer cleanly") — an upstream flake, not a
 * wrong verdict — so the chip is clicked again (up to 3 attempts) when that
 * error panel appears.
 */
export async function runChip(page: Page, title: string, expectedHeading: RegExp) {
  const chip = page.getByRole("button", { name: chipName(title) });
  const card = page.locator("article[aria-labelledby='verdict-title']");
  // Scoped to #main so Next.js's own <next-route-announcer role="alert"> is ignored.
  const alert = page.locator("#main [role='alert']");
  await expect(chip).toBeVisible();

  for (let attempt = 1; attempt <= 3; attempt++) {
    await expect(chip).toBeEnabled({ timeout: 30_000 });
    await chip.click();
    await expect(card.or(alert).first()).toBeVisible({ timeout: 60_000 });
    await expect(card.or(alert).first()).not.toHaveText(/^\s*$/, { timeout: 5_000 }).catch(() => {});
    if (await card.isVisible()) {
      await expect(card.getByRole("heading", { level: 2 })).toHaveText(expectedHeading);
      return card;
    }
    const text = await alert.innerText();
    if (!/didn't answer cleanly|busy/i.test(text)) {
      throw new Error(`Check failed with an unexpected error: ${text}`);
    }
    if (attempt === 3) throw new Error(`Model failed ${attempt} times in a row: ${text}`);
  }
  throw new Error("unreachable");
}
