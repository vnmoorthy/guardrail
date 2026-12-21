# Redesign lane: Rules, Activity, Connect, 404/error (rd-pages)

## Done
- **Rules** (`src/app/rules/page.tsx`, `src/components/RulesForm.tsx`, `src/components/rules/*`):
  - "In plain words" ink card: one sentence summarising the rules (draft if valid, else saved), key values highlighted with the `.hl` marker, "Not saved yet" badge when dirty.
  - Presets Strict / Balanced (= server defaults from `rules.json`) / Relaxed; `aria-pressed`, they only fill the fields, Save still required.
  - Slider + number box for spending limit ($5–$500 slider, any amount typed up to $1M), commitment (1–36 slider, up to 120 typed) and added fees (0–50% slider, up to 100 typed). Same validation, ids and messages as before.
  - Preview (sticky on desktop): the three saved examples as receipts with a verdict stamp, judged by the real `evaluate()` from `rules-engine.ts`, client-side, on recorded extractions. Shows "Saved rules: X → now Y" when a change flips a verdict. No model call, nothing written.
  - Recorded extractions: `src/components/rules/saved-extractions.json`, made by the new `scripts/save-example-extractions.ts` (one real `runCheck` per example in a throwaway GUARDRAIL_HOME, `log: false`; reproduces BLOCK / ASK / ALLOW under the defaults, checked by unit tests). Re-run that script if examples/ change.
  - Sticky save bar: Save rules, Discard changes, Reset to defaults with the confirm step.
- **Activity** (`src/components/ActivityLog.tsx` + `.module.css`): summary tiles from the real log (Checks, Blocked, Asked you, Approved anyway; no "money saved" figure), rows with merchant initial tinted by verdict, verdict stamp, source tag (Web / Chrome / AI agent / Demo script), price, time. Decision filters (same names), source select, search, expandable detail (`aria-expanded`), "Show more" paging past 30 rows, clear with confirm, an empty state with a receipt placeholder and links to Check a page / Connect an agent.
- **Connect** (`src/components/ConnectGuide.tsx`, page): 4 steps with live status (server, API key, connected, tried it); tabs Claude Code / Claude Desktop / Chrome extension (roving tabindex, arrow keys, `#mcp` `#desktop` `#extension` deep links); copy buttons; the ADT test prompt (copyable, wraps); "What success looks like" panel with the saved ADT page judged under the user's rules; a live panel that polls the log and says "It works" when an AI agent or Chrome check arrives. `HealthStatus.tsx` removed (only Connect used it). `CopyBlock` got an optional `wrap`.
- **404 / error**: same eyebrow + big heading layout with a receipt slip (`src/components/StatusSlip.tsx`) stamped 404 / Error. Same accessible names and links.

## Verification
- `npm run typecheck`: clean. `npx vitest run`: 11 files, 204 tests pass (new `tests/rules-preview.test.ts`: recorded verdicts reproduce, $20 limit blocks PragProg, Relaxed allows Coursera, evidence warnings stay, summary sentence).
- E2E, isolated copy at /tmp/guardrail-rdpages on port 3500 (Playwright 1.65.1 borrowed from another local project): `rules.spec.ts`, `activity.spec.ts`, `pages.spec.ts`: **13/13 pass**. New tests: presets + live preview + discard + save; invalid value not saved; activity tiles, search, source filter, expandable rows, empty-state links; connect tabs + test prompt copy + deep link.
- Screenshots looked at: 1440 and 375, light and dark, for all four pages; no horizontal scroll at 375.

## Notes for other lanes
- `tests/e2e/pages.spec.ts`: only the connect test was changed (tabs must be clicked before their copy buttons). The home lane's uncommitted edits to that file were left unstaged.
- Activity spec now scopes rows to `getByRole("list", { name: "Activity entries" })`; the old `ul.divide-y li` also matched elements outside the log.
- First full run had two failures in the home checker flow (approve button not found; PragProg still Allow after saving $20). Both passed after re-syncing the home lane's newer files, so they were from catching that lane's files mid-edit.
