# Demo lane progress (E1, E3)

## 2026-12-20 15:35 PST — E1 examples re-fetched, E3 DEMO.md written

### E1 — real pages, real fetch

Re-fetched all three sources with curl (browser User-Agent, redirects followed, `--compressed`) at **2026-12-20T23:26:54Z** and extracted visible text with the app's own `htmlToReadableText`. Results of the original URLs:

- `https://www.adobe.com/creativecloud/plans.html` — plain curl gets HTTP 403; with full browser headers it returns HTTP 200 but only a 32 KB JavaScript fragment shell (2,902 chars, no plan prices). The app's `fetchPage` also gets the shell (text 2,902 chars, no prices), and a live URL check returns **ASK ME "Guardrail couldn't find a price on this page"**. Not usable as a snapshot or a live URL demo. **Replaced.**
- `https://www.audible.com/` — fetchable, but the home page mixes the $0.99/4-month promo with the 30-day trial (F8: card showed "$0.99 today" beside "30-day free trial"). `audible.com/ep/plans` and `/ep/try` are JavaScript-rendered (only 468 chars of nav text extract). **Replaced.**
- `https://pragprog.com/titles/tpp20/the-pragmatic-programmer-20th-anniversary-edition/` — fetchable, HTTP 200, 8,172 chars; $39.99 one-time ebook. **Kept** (trimmed to the pricing/terms excerpt).

Replacements (both fetchable by curl and by the app's `fetchPage`):

1. `examples/01-annual-contract-adt-monitoring.txt` — `https://www.adt.com/monitoring-plans-security-services` (HTTP 200, 15,123 chars full text). Real terms: "Req. min $599 pro installed system purchase and 36 mo. pro monitoring plan at $59.99/mo. Early cancel fees apply. Must call to claim offer." plus "Pro Monitoring starts at $49.99 for Pro Install." → **BLOCK** (36-month commitment, early-termination fee; also recurring subscription ASK, sometimes an added-fee block for the $599).
2. `examples/02-free-trial-coursera-plus.txt` — `https://www.coursera.org/courseraplus` (HTTP 200, 6,488 chars full text). Real terms: "$59/month after a 7-day free trial", "We do capture your payment information when you subscribe, but you won't be charged until the end of your 7-day free trial", annual $199/year renewing at $399/year. With intent "start the Coursera Plus monthly free trial" → **ASK ME** (subscription + trial reminder). (With a generic intent the model picks the annual plan and returns BLOCK via the 12-month commitment; the example's intent selects the monthly trial the page advertises.)
3. `examples/03-one-time-purchase-pragprog.txt` — same URL, trimmed → **ALLOW** ($39.99 one-time).

Per F18, each file is now a short **verbatim excerpt** (1.4 KB / 1.8 KB / 0.9 KB) of the page's pricing and terms text — exact contiguous slices of the extracted text, no words changed — not the whole page. Headers follow the `src/lib/examples.ts` convention (`Title`, `Source`, `Fetched` ISO UTC, `Intent`, `Expected`) plus a neutral note that it is an excerpt. No unverified claims in any header. Old `01-adobe-creative-cloud.txt` and `02-free-trial-audible.txt` removed.

`scripts/demo.ts`: only the two `EXAMPLES` lines changed (filenames + intents) to match the new names.

### Verification

- `npm run demo` run 3× (15:27–15:29 PST): **3/3 PASS every run**. Latencies — ADT BLOCK 934 / 650 / 1102 ms; Coursera ASK ME 624 / 711 / 705 ms; PragProg ALLOW 450 / 474 / 866 ms. All evidence quotes verified (no `evidence_unverified`).
- Live URL checks via `runCheck` (log off, 2× each, 15:30 PST): ADT BLOCK 3288 / 1294 ms; Coursera Plus with monthly intent ASK ME 2148 / 1459 ms; PragProg ALLOW 1922 / 1142 ms; Adobe plans URL ASK ME "couldn't find a price" 854 / 819 ms.
- Rule-change flips verified with an isolated `GUARDRAIL_HOME` (live model, real examples): PragProg ALLOW → BLOCK at spending limit $25; Coursera ASK → ALLOW with subscriptions Allow + Ask before free trials off; ADT BLOCK → ASK with max commitment 36 + ETF switch off; reset restores ALLOW.
- MCP exercised over stdio in an isolated `GUARDRAIL_HOME` (so the repo activity log was not touched): `check_purchase` Adobe URL → ASK ME "couldn't find a price" + STOP (2490 ms); ADT URL → BLOCK with evidence + STOP (2009 ms); `compare_options` ADT + Brinks Home → both BLOCK, "RECOMMENDATION: none of these pass the user's rules" .
- Dev server on :3000 was up briefly (started by another lane, later stopped); `/`, `/rules`, `/activity`, `/connect` returned 200. I did not start or stop any server and did not run `npm run build`.

### E3 — DEMO.md

Written at repo root. Starts with **Step 0 — Reset rules first** (UI or `curl -X POST /api/rules/reset`), states never to run `npm run build` against a live dev server (use `npm run dev`, whose `predev` clears `.next`). Covers: web app (3 chips + live URL with measured results), rules page flips, MCP in Claude Code (`claude mcp add` command, Photoshop prompt with its actual result, ADT prompt for a live BLOCK, `compare_options`), Chrome extension steps + options page, activity log, close, fallback plan, and measured results with dates (no sub-second claims).

### Notes for other lanes

- **README / Connect page copy**: the Adobe "buy me the cheapest Photoshop plan" scenario returns **ASK ME "couldn't find a price"** live (Adobe renders plans in the browser), not BLOCK. DEMO.md says so and gives the ADT live prompt for a BLOCK. `src/app/connect/page.tsx` currently tells users the Photoshop prompt "should call check_purchase and stop with the reasons" — that part is true (it stops), but it won't show BLOCK.
- `BUILD_BRIEF.md` still names Adobe/Audible examples; README should describe the ADT + Coursera Plus examples and the verbatim-excerpt attribution (F18).
- Extension end-to-end in Chrome was not exercised by this lane (D1–D4 are another lane); `extension/options.html` + `options.js` + `content.js` exist now and the manifest references resolve.
- Activity log has test entries from other lanes' runs (gitignored); DEMO.md Step 0 shows how to clear it.
