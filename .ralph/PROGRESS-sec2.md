# PROGRESS — correctness and security lane 2 (2026-12-21)

Commits: ae7bdee (API access), bac73c1 (verdict fixes + tldts), 4d269a4 (README), 552475e (benchmark), plus this file.
Each finding has a regression test, written and seen failing before the fix: `tests/controls-api.test.ts` (#1, #10)
and `tests/sec2.test.ts` (#2–#9, #11; 25 tests, 21 failed before the fixes).

## Fixed
1. **Purchase marks.** `POST /api/log/purchase` always calls `assertOwner`: web app (same origin) or the owner token.
   A `chrome-extension://` Origin gets no exemption. README says plainly that a program running as you can forge
   headers or edit `data/`, so this guards against mistakes and ordinary agents, not malware.
   **For the extension lane:** "I bought this" from the popup now needs the owner token; it gets 403 without one.
2. **Redirects.** `fetchPage(url, { hops })` records every URL requested (link + each redirect). `runCheck` BLOCKs
   before the model call if any hop is a blocked store, even when the fetch then fails (MCP fallback included).
   Trust, "bought before", the site shown and the log all use the final URL. compare_options goes through the
   same path and prints the final URL.
3. **Renewing top-ups.** The top-up → one-time rewrite is skipped when any price quote or page sentence showing
   that price has a per-period price or renewal, or `auto_renew` is true.
4. **Percentage fees.** Checkout percentage fees count toward `max_added_fees_percent` and are added to the first
   year as "about $X fee (25%)". An explicit dollar amount next to the percent is kept. Percentages of the user's
   own sales ("online store", "of your sales", "per sale", "commission") are an info note.
5. **Intro price.** For a prepaid term, the limit is compared with the larger of today's charge and the next
   regular charge ("Charges $1.00 today, then $2400.00 per year — above…"). A new `intro_price` info reason always
   shows the renewal. An annual intro adds the regular charge to the first year ($2,401). A prepaid year paid today
   is unchanged.
6. **Short term, different renewal.** `normaliseExtraction(ex, pageText)` parses a stated renewal ("then renews …
   at $12.99/month") from verified quotes/page sentences into new optional fields `renewal_price`/`renewal_period`
   (filled by code, not the model). A prepaid term under 12 months ("for 6 months", not "every 6 months") is
   totalled with the renewal ($149.88), else counted once with "renewal price not shown" and marked a minimum.
7. **Metered pricing.** Per-second/hour/minute, pay-as-you-go, per-GB or per-token wording next to the price, or a
   sub-cent unit price plus metered wording anywhere on the page, sets `usage_based` with a page quote → no "due
   today", verdict at least ASK.
8. **tldts 7.6.4** (MIT, published 2026-11-30), installed with `--save-exact`. `registrableDomain` uses
   `getDomain(…, { allowPrivateDomains: true })`: alice.myshopify.com, x.com.co, b.com.pl. Blocked entries match the
   host or any parent, so an old saved `myshopify.com` still blocks every shop; trust matches only a real
   registrable domain, so that entry trusts nothing. The hand-written suffix table is gone.
9. **Softening values need a verified quote.** With the page text, `usage_based`, `trial_requires_card: false`,
   `upfront_months` and `billed_upfront_total` are dropped when their quote isn't on the page, and the top-up word
   must be in a verified quote. Trust comes from the final URL, not page text.
10. **Pause and non-browser clients.** `/api/check` from a client with no Origin and no Sec-Fetch-Site counts as an
    agent while paused (whatever `source` it claims), unless it sends the owner token. `npm run demo` calls the
    library directly and still passes.
11. **MCP output.** `formatResult` adds `exitText(r)` and "Cheapest over a year: …" with the plan's page quote. The
    untrusted-page-text note appears whenever any quote is printed (reasons, exit terms or plans); quotes are on one
    line with `"` turned into `'`. The first-year line says "at least" when the total is a minimum.
12. **Chart.** `docs/benchmark.png` regenerated from this run's `docs/benchmark.json` (same HTML/SVG-via-Playwright
    style as before, renderer kept outside the repo). The chart, JSON, `docs/BENCHMARK.md` and the README table
    all show the 01:49 UTC run.

## Verification
- `npm run typecheck`: clean. `npm test`: 316/316 pass (19 files).
- `npm run mcp:smoke`: passed.
- `npm run demo`: 3/3 expected (BLOCK 1175 ms, ASK 736 ms, ALLOW 591 ms).
- `scripts/bench.ts` N=10: 30/30 matched, 0 errors, p50 673 ms, p95 975 ms (previous run: 689 / 913).

## Notes / open
- My commit bac73c1 (`-- src/lib`) also picked up the UI lane's uncommitted `decline` function in
  `src/lib/store.ts` (+25 lines). It typechecks and all tests pass. I didn't rewrite history; the UI lane's route
  and tests are still theirs to commit.
- Prepaid gating (#9) covers the explicit up-front fields. An "annual" billing period whose quote isn't on the page
  still counts as prepaid for lock-in; the price-quote check already turns that verdict into ASK at least.
- The renewal and metered detection use fixed English patterns; other phrasings fall back to the model's fields.
- Store lists can't newly add a bare shared suffix (`myshopify.com` → "isn't a store's domain").
- First-year renewal fix: an annual promo whose page says how long today's price lasts ("$29.99 first yr") now totals today's charge only, with `renewal_note` "Renews at $59.99/year after the first year."; short trials (trial_days, days/weeks) still count the annual charge and BLOCK; no stated term counts it and sets `first_year_is_estimate`. The spending limit judges today's charge for a prepaid promo year and notes the higher renewal (src/lib/rules-engine.ts, tests/renewal.test.ts).
- renewal_price/renewal_period now count only from a quote verified on the page that shows that exact amount and names the same plan as the price quote (Disney+ $13.99 add-on case); otherwise dropped → "renewal price not shown", total a minimum (src/lib/evidence.ts). typecheck clean, 359/359 tests, demo 3/3; benchmark not re-run (no docs numbers changed).
