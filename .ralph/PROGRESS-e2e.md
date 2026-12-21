# E2E lane — Playwright tests for the web app

## Files added (only these)
- `playwright.config.ts`
- `tests/e2e/helpers.ts`
- `tests/e2e/home.spec.ts`
- `tests/e2e/verdict-actions.spec.ts`
- `tests/e2e/rules.spec.ts`
- `tests/e2e/activity.spec.ts`
- `tests/e2e/pages.spec.ts`

## Result (last full run, Dec 20 2026, isolated copy on port 3400)

**16 passed, 2 skipped (`test.fixme` for a real app bug), 0 failed — 1.0 min.**

| Spec | Test | Result |
| --- | --- | --- |
| home | home loads with hero, checker and example chips | pass |
| home | ADT chip → **Block**, quotes "Early cancel fees apply." and "36 mo. pro monitoring plan", $49.99/mo | pass |
| home | Coursera chip → **Ask me**, quotes for recurring subscription + 7-day trial, $59.00/mo, $708.00 | pass |
| home | PragProg chip → **Allow**, "Cleared by your rules", no Block/Ask reasons, fine-print quote visible, $39.99 one-time | pass |
| verdict-actions | Copy summary → clipboard has "Guardrail: ASK ME" + "On the page:" and toast | pass |
| verdict-actions | Download trial reminder (.ics) → `.ics` file, valid VCALENDAR/VEVENT, toast | pass |
| verdict-actions | Approve anyway → button becomes "Approved anyway ✓" (disabled), override in `/api/log` | pass |
| verdict-actions | Check another → verdict gone, text/intent cleared, chip unpressed | pass |
| rules | budget $100 → $20 saved via UI flips PragProg Allow → Block; Reset to defaults restores $100 and Allow | pass |
| activity | 3 entries shown (Allow, Block, Approved override); filters All / Allow / Ask me / Block / Approved anyway each correct; Clear log (confirm) empties UI + `/api/log` | pass |
| pages | connect: health card resolves; all 3 Copy buttons (Terminal, claude_desktop_config.json, Extension folder) copy the right text | pass |
| pages | 404: HTTP 404, "This page doesn't exist", links to /rules, /activity, / | pass |
| pages (390px) | `/rules`, `/activity`, `/connect`, `/no-such-page` no horizontal scroll | pass |
| pages (390px) | `/` no horizontal scroll | **fixme — app bug** (below) |
| pages (390px) | home chip → verdict card fits viewport | **fixme — same app bug** |

## App bug found (kept as `test.fixme`)

**Home page overflows horizontally at 390px.** The longest example chip, "The Pragmatic Programmer, 20th Anniversary Edition (ebook)", is `white-space: nowrap` and measures **415px** wide (chip list is inside a 358px-wide section). Because the chip lives in a single-column CSS grid whose item has `min-width: auto`, the whole grid column grows to 415px, the hero text and checker card stretch with it, and `document.documentElement.scrollWidth` is **431px** against a 390px viewport (41px of horizontal scroll). Measured with Playwright at viewport 390×844 on `/`. Fix direction: let the chip wrap or shrink on small screens (e.g. `max-w-full whitespace-normal text-left` on the chip, or `min-w-0` on the Checker wrapper in `src/app/page.tsx`). The two mobile home tests are marked `test.fixme` with this description in `tests/e2e/pages.spec.ts`; remove `.fixme` once fixed. (`/rules`, `/activity`, `/connect`, `/404` do not overflow; `/connect` code blocks scroll inside their own `pre`.)

## Notes / caveats
- **Upstream model flake:** under concurrent load the Fireworks call sometimes returns HTTP 502 ("The AI model didn't answer cleanly"). It happened 3 times across the runs for the ADT chip (and was not reproducible on immediate retry: same input returned BLOCK in ~0.7–1.3 s). The app does not retry 502s; `runChip()` in `helpers.ts` clicks the chip again (max 3 attempts) only on that error code, so a genuinely wrong verdict still fails the test. Worth considering a 1-retry in `src/lib/check.ts` / `llm.ts` for the live demo.
- **ADT verdict varies in which reasons it lists** (spending-limit block on $599 vs added-fees block; F32), but it is always **Block** with the 36-month and early-cancel-fee quotes — tests assert only those stable facts.
- **PragProg ALLOW now shows one fine-print Note** ("No discounts allowed", quote "This title is not eligible for any sales, coupons, or other discounts.") — not "No catches found" as DEMO.md §1 still says. Test asserts no Block/Ask reasons + the quote. DEMO.md may want updating.
- **`@playwright/test` is not in `package.json` / `node_modules`** (out of this lane's scope; `package.json` and `tsconfig.json` untouched). `playwright.config.ts` and `tests/e2e/*.ts` start with `// @ts-nocheck -- remove once @playwright/test is installed` so `npm run typecheck` stays green until then. To run: `npm i -D @playwright/test` (or `npx --yes -p @playwright/test playwright test`), then `npx playwright test`. The config starts `npm run dev -- -p 3400` itself (`reuseExistingServer: true`) and expects `FIREWORKS_API_KEY` in `.env.local`.

## How it was run
1. Isolated copy in the scratchpad (rsync without `.next`, `data`, `.git`, `node_modules`; `node_modules` APFS-cloned — Turbopack rejects a symlinked `node_modules`; `.env.local` symlinked, never printed). Playwright 1.65.1 + cached Chromium 1255 linked from another local project.
2. `npm run dev -- -p 3400` in the copy (fresh empty `data/`, real Fireworks key via `.env.local`).
3. `node node_modules/playwright/cli.js test` (= `npx playwright test`) — full suite run three times: run 1 exposed selector/test issues + the mobile bug (fixed tests / marked fixme), run 2 hit the upstream 502 flake, run 3 final: 16 passed, 2 skipped, 1.0 min.
4. Server on 3400 stopped afterwards; port confirmed free. Real repo `data/` and the server on :3000 were never touched.
