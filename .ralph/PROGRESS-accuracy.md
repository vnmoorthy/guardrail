# PROGRESS — accuracy + exit-terms lane (2026-12-21)

Commits: 4278f51, 9319453, bf3ebb1, 29166bb, 1dbb1ab (plus this file).

## Bugs fixed (each has a regression test; most are in `tests/accuracy.test.ts`)
1. **Word order (critical).** `htmlToReadableText` now walks the DOM in true document order. Inline tags stay in place and block elements become line breaks, which are then collapsed to single spaces. `"<p>We offer a <b>14-day guarantee</b> (except cash)</p>"` → `"We offer a 14-day guarantee (except cash)"` (`tests/extract.test.ts`).
   - Examples re-fetched with the fixed extractor. Coursera and PragProg excerpts were replaced with verbatim text from the new fetch and given new `# Fetched` times. The old PragProg text read "here for (USD) $39.99"; the page actually says "$39.99 (USD)", which was a real reordering from the old extractor. ADT now refuses automated access (HTTP 403). Its excerpt is from the earlier fetch, trimmed to passages with no inline markup, and a `# Re-fetch` note in the file says so.
   - Saved extractions used by the rules preview (`src/components/rules/saved-extractions.json`, the other lane's file): all quotes still verify against the new example text, and `fetchedAt` matches. I did not regenerate them. They don't have the new optional fields (refund/plans), which is fine for the preview.
2. Download cap raised from 2 MB to 8 MB. `script/style/noscript/template/svg` are stripped with a regex before cheerio parses the page (a test covers 6 MB of inline script).
3. **Prepaid is not lock-in.** New `prepaidMonths`/`lockInMonths` in `rules-engine.ts`. A commitment counts only when there is an early-exit fee or the commitment runs past what today's charge covers. For prepaid terms, the amount charged today is compared with the spending limit ("Charges $228.00 today for 12 months up front — above…"), and an info reason says "You pay for 12 months up front…". The prompt now says a prepaid term has `commitment_months` 1. README rules table updated (2 rows only).
   - **Behaviour change:** an annual price above the limit (for example $600/yr with a $100 limit) now BLOCKs on the charge, where before it was spread as $50/month. This is the intended behaviour from the brief; the old test was updated.
4. First-year total: if today's price ≈ per-month price × 12/15/24/36, it is treated as one prepaid term (Squarespace: "$228.00", not "$228 today + 11 × $19"). A fee whose quote shows `2%` (not `$2`) becomes `percent: 2, amount: null` and is never counted as dollars. A required cost with no amount makes the total "at least $X", with "(amount not shown)" in the breakdown.
5. Per-month price for a term billed up front: new extraction fields `billed_upfront_total` and `upfront_months`. If the page shows the real charge, that charge is used. If not, the first-year total is null, the card says "The page doesn't show the amount charged up front", and an ASK reason explains. "Annual, billed monthly" is still a 12-month commitment. The prompt tells the model to follow the billing period the user asked for in the intent.
6. `usage_based` → nothing is due today and there is no first-year figure; an ASK reason explains, and the no-price ask is not raised. `trial_requires_card: false` → the trial gets an info note ("can't turn into a paid plan by itself") and the first year is $0. A top-up or credit pack is treated as one-time unless it auto-recharges.
7. Quotes with template placeholders (`{ar}`, `{{price}}`, `${x}`, `[[x]]`, `%X%`) count as unverified even when they appear on the page, so they are never shown, and a price backed only by one can't ALLOW.
8. The no-price message now says the page may load prices with JavaScript and points to pasting the text or using the extension.

## New features
- **How do I get out?** `CheckResult.exit` holds `{refund, cancel, early_exit}`. It is built in code (`exitTerms`) from verified quotes only; anything else shows "Not stated on this page. Ask the seller." It is rendered on the web card, in the extension popup and its copied summary, and in the web copied summary (`summarise`).
  - **For the MCP lane:** `exitText(r)` in `src/lib/format.ts` returns the printable block. Adding `lines.push("", exitText(r))` to `mcp-format.ts` is a one-line change; I did not touch that file because MCP is outside my scope.
- **Plans side by side:** the model returns `plans` (at most 4, capped in `normaliseModelOutput`). A plan is kept only if its quote is on the page and shows its price. `planRows` works out the first-year cost in code and marks the cheapest when it is the only lowest. The table shows only when 2 or more plans survive, and fits 375px (quote under the plan name).
- **Can't read this page?** For a URL check that returns 424 or a no-price result, the checker switches to the paste box in place. It keeps the URL (sent with the pasted text) and the intent, shows one line about the Chrome extension, and focuses the textarea. Nothing tries to get around bot protection.

## Verification
- `npm run typecheck`: passes. `npm test`: 273/273 pass.
- `npm run demo`: 3/3 expected (BLOCK 808 ms, ASK 736 ms, ALLOW 611 ms).
- `scripts/bench.ts` N=10: 30/30 matched, p50 689 ms, p95 913 ms (the previous run was 651/802). `docs/BENCHMARK.md` and `docs/benchmark.json` are updated; `docs/benchmark.png` was not regenerated, and the doc says so.
- Isolated copy on port 3520: a live `/api/check` on the Coursera example returned the exit terms (refund and cancel with quotes, early exit not stated) and 2 plans (monthly $708 vs annual $199, cheapest marked). Screenshots at 375px: the exit section and plans table do not overflow (scrollWidth 375). The can't-read flow against adt.com (403) in dark mode showed the note, kept the intent and focused the textarea.

## Not done / open
- MCP print of the exit terms (see the note above for the MCP lane).
- The extension popup does not show the plans table. Exit terms are shown there.
- The Coursera "Billed Annually" plan quote can be `$399$199/year`: the page puts the struck-through price right next to the real one with no space. The quote is verbatim, just not pretty.
- No e2e spec was added for the new sections. No existing e2e spec referenced the changed text.
