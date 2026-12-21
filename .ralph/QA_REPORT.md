# QA report — Guardrail (HEAD 31d4169)

Run: isolated `git archive` copy of HEAD at `/tmp/guardrail-qa`, dev server on `127.0.0.1:3560`, fresh `data/`, no writes to the real repo `data/`. Browser: gstack browse (headless Chromium). 20 real pages checked through `POST /api/check` (one request each, 2 s pace) and each page's HTML read separately to verify.

Health score: **88 / 100 (B)**. Console clean except errors deliberately provoked by bad-URL (400) and unreachable-URL (424) tests. No broken links. No horizontal scroll at 375 / 768 / 1440. Keyboard focus rings visible (2 px outline, skip link works). Light and dark themes both render correctly. Design score B, AI slop score A (no purple gradients, no 3-column feature grid, no emoji decoration, real typographic identity).

---

## Must-fix before demo

### 1. ADT saved example now disagrees with DEMO.md, the home Replay card and the Rules preview
- **Steps:** open `/`, click the **ADT Pro Install monitoring plans** chip (Paste text tab fills with the saved excerpt and runs). Then compare with the home "Replay" receipt card and the Rules page preview card.
- **Expected (DEMO.md §1 and §2):** BLOCK with "Charges $599.00 today — above your spending limit of $100 per purchase"; costs Due today **$599.00**, First year **$1,148.89** (hover: "$599.00 today + 11 × $49.99"); 4 reasons including Spending limit.
- **Actual:** BLOCK still, but **Due today: —**, First year **$1,198.88** ("12 × $49.99 + $599.00 pro installed system purchase"), only 3 rules fired (Max commitment, Early-termination fee, Subscriptions) — **no Spending-limit block**. The home Replay card and the Rules preview still show $599.00 / $49.99/mo / $1,148.89 and the old "Charges $599.00 today" reason for the same saved page. A presenter reading DEMO.md will say numbers that are not on the card.
- **File guess:** `src/components/Checker.tsx`, `examples/01-annual-contract-adt-monitoring.txt`, `src/components/home/adt-replay.ts`, `src/components/rules/saved-extractions.json`.

### 2. "Reset to defaults" does not clear paused agent buying or blocked stores; pause/stores save immediately
- **Steps:** `/rules` → turn **Pause agent buying** on (saves immediately, API shows `agent_purchases_paused: true`) → add blocked store `shop.example.com` (saves immediately, stored as `example.com`) → click **Reset to defaults** → **Reset**.
- **Expected:** a clean default state (DEMO.md Step 0 / "Verdicts look wrong" relies on reset returning to defaults). The page also says presets "fill in the rules below. Nothing changes until you save."
- **Actual:** the numeric rules reset to defaults and persist, but **Blocked stores (1) stays** and **Pause agent buying stays on**; API still returns `blocked_stores:["example.com"]` and `agent_purchases_paused:true`. With pause on, every AI-agent check (MCP / extension agent calls) is a Block without reading the page — a rehearsal leftover would break the demo even after Reset. Pause and store edits also bypass the Save button, unlike every other field.
- **File guess:** `src/components/RulesForm.tsx`, `src/components/rules/SpendingControls.tsx`, `src/app/api/rules/route.ts`.

### 3. Adobe plans URL no longer returns "ASK ME — couldn't find a price"; it is refused with 403
- **Steps:** `POST /api/check` with `{"url":"https://www.adobe.com/creativecloud/plans.html"}` (same as DEMO.md §1 live-URL table).
- **Expected (DEMO.md):** ASK ME, "Guardrail couldn't find a price on this page", ~0.8 s.
- **Actual:** HTTP 424, `www.adobe.com refused automated access (HTTP 403). Paste the page text instead, or use the Chrome extension on the page.` (UI falls back to the Paste text tab, which is graceful.) If the demo mentions Adobe, either update DEMO.md or expect the paste fallback.
- **File guess:** `DEMO.md`, `src/lib/check.ts` (fetch/refusal path).

### 4. Five of 20 real pricing pages get the wrong terms (see table): Linear, Vercel, Cloudflare misread as usage-based; Mailchimp invents a 12-month lock-in; GitHub applies Enterprise trial to Team
- **Steps:** `POST /api/check` with the URL only, Balanced rules.
- **Expected vs actual:**
  - **Linear** (`https://linear.app/pricing`): page shows "Basic $10 per user/month … Billed yearly" and "Business $16 per user/month". Actual: BLOCK, "Priced by usage: nothing fixed is due today" plus "locks you in for 12 months" from the words "Billed yearly". Usage-based is false and billing frequency is not a 12-month lock-in.
  - **Vercel** (`https://vercel.com/pricing`): page shows "Pro … $20 /mo." (Hobby $0). Actual: ASK, "Priced by usage: nothing fixed is due today", evidence "Only pay for actual execution time, not idle resources" (a compute feature note). The $20/mo Pro plan was missed.
  - **Cloudflare** (`https://www.cloudflare.com/plans/`): page shows "Pro … $20 /mo billed annually, or $25/mo billed monthly". Actual: ASK, "Priced by usage: nothing fixed is due today", evidence is a nav snippet ("Custom Annual price per user …").
  - **Mailchimp** (`https://www.mailchimp.com/pricing/`): page says "Cancel or downgrade to our Essentials or basic Free plans at any time." Actual: BLOCK — "This locks you in for 12 months; your maximum commitment is 1 month", evidence "Businesses with 10,000+ contacts can save 15% on their first 12 months." A discount period was read as a commitment.
  - **GitHub** (`https://github.com/pricing`): page shows Team "$4 USD per user / month"; the "Start free for 30 days" trial links to `/organizations/enterprise_plan`. Actual: ASK with "Free trial converts to paid: 30-day free trial…" and first year **$44.00 = 11 × $4.00 after a 30-day free trial** — the trial belongs to Enterprise, not Team.
- **File guess:** extraction prompt / `src/lib/check.ts` / `src/lib/rules-engine.ts`.

### 5. Bad URL error is a raw schema string (polish, not demo-blocking)
- **Steps:** on `/`, Page URL tab, type `not a url`, click **Check before I pay**.
- **Expected:** a human sentence like "Enter a full web address, e.g. https://example.com/pricing".
- **Actual:** inline error reads `url: Invalid URL`. (Empty submit is good: "Enter the address of a pricing or checkout page." Unreachable URL is good: switches to Paste text with "Can't read this page?" and a 424 handled gracefully.)
- **File guess:** `src/components/Checker.tsx`.

---

## What worked (tested on :3560)

- **Checker:** Page URL and Paste text tabs; empty submit, bad URL, unreachable URL (falls back to paste with the domain kept), no-price page (`https://example.com/` → "Paste the text of a pricing or checkout page." after paste-tab state); three example chips: ADT → BLOCK, Coursera Plus → ASK ME ($0 today, $59/mo, $708 first year, 7-day trial, annual plan $199 marked CHEAPEST OVER A YEAR, `.ics` download button, Change rule links), PragProg → ALLOW ($39.99 one-time). Console had no app errors beyond the deliberate 400/424.
- **Verdict buttons:** Approve anyway → "Approved anyway ✓", reveals "I bought this"; I bought this → "Bought ✓", Activity shows "Bought" and Confirmed this month count 1 (USD $0.00 because Coursera's due-today is $0); Don't buy → "Not buying ✓"; Copy summary / Copy Terminal / Copy config / Copy prompt all show the graceful fallback "Couldn't copy — select the text and copy it instead" in headless (clipboard blocked by environment, not an app bug).
- **Rules:** Strict preset updates plain-words summary and preview ("NOT SAVED YET"), Save persists and preview becomes "All changes saved"; Balanced/Relaxed present; Reset to defaults → inline Reset/Cancel confirm works for numeric rules; monthly total toggle shows input and validates empty with "Enter an amount from $1 to $1,000,000, or turn the monthly total off."; blocked store normalizes `shop.example.com` → `example.com`; invalid store shows `"not a store" isn't a web address. Enter one like example.com.`; pause copy explains agents can turn it on, never off. Preview cards for the three saved examples render BLOCK / ASK ME / ALLOW.
- **Activity:** filters All 22 / Allow 3 / Ask me 13 / Block 5 / Approved anyway 1 all filter; source dropdown; search "coursera" returns the check + approval rows; no-match state says "Nothing matches this filter" with "Show everything"; undecided rows have inline Don't buy / Approve anyway; expanded row shows Verdict, Reason, Asked to, Page, Due today, Recurring, From, When, Checked in, Model; Undo "I bought this" works with toast "Unmarked: no longer counted this month"; Block this store works with toast "Blocked coursera.org: future checks there are blocked without reading the page"; Clear log shows "Delete all 22 entries?" with Clear log / Cancel (cancelled, nothing deleted); counts stay consistent (21 checks + 1 approval = 22 log entries).
- **Connect:** three tabs (Claude Code / Claude Desktop / Chrome extension) update the hash (#desktop, #extension), copy buttons present, refresh button present, health checks show Running v0.1.0 and "Fireworks API key: Configured". Minor: the Chrome-extension tab text says the extension talks to "http://localhost:3000" even when the app is served on another port (hardcoded default, fine for the 3000 demo).
- **404, theme, keyboard, responsive:** `/does-not-exist` renders the receipt 404 with three links; theme button cycles system → light → dark and persists in localStorage; Tab shows visible 2 px focus outlines on skip link and nav; 375, 768 and 1440 have no horizontal scroll; dark mode surfaces and contrast look correct in real screenshots.

---

## Design review (report-only, real screenshots at 1280, 1440, 768, 375, light + dark)

- **Hierarchy:** strong. Hero headline > checker card > receipt; eye goes headline → check button → receipt stamp. One primary CTA per view. Activity and Rules have clear single-purpose layouts. No AI-slop patterns found (no purple gradient, no 3-column icon grid, no emoji decoration, no uniform bubbly radii; receipt/ledger metaphor is distinctive and consistent across home, 404, verdict).
- **Typography:** two-family system (sans UI + mono/condensed receipt), clear scale, curly quotes used, numbers aligned in receipt. No issue.
- **Spacing / alignment:** consistent 8-ish rhythm, cards aligned to one grid, footer columns aligned. No floating elements. Full-page screenshots show the Rules sticky save bar mid-page and over the dark "In plain words" card; this is a sticky-position artifact of full-page capture — in a real viewport the bar sits at the bottom and the card is clean (verified with viewport screenshots).
- **Color / contrast:** warm paper light theme and deep green dark theme are coherent; semantic stamps (ALLOW green, ASK amber, BLOCK red) also carry text labels, not color alone. Dark mode uses elevated surfaces, not pure-white text.
- **Motion:** no distracting motion observed; verdict money values are static per the recent polish; no layout shift seen on chip clicks beyond the card appearing below the fold.
- **Unclear words / unfinished:**
  - "Reset to defaults" only resets some fields while stores and pause save instantly — the save model is inconsistent with "Nothing changes until you save" (see must-fix 2).
  - The Rules preview card and home Replay card show different ADT numbers than the live ADT chip (see must-fix 1) — looks like stale fixture data.
  - Activity "Confirmed this month $0.00 / 1 purchase you marked I bought this" is accurate (Coursera due today $0) but reads oddly at a glance; consider "1 purchase, $0.00 due today" wording.
  - Connect Chrome tab hardcodes localhost:3000.
  - Empty verdict states / loading states were not observed as broken; no placeholder text.

---

## 20 real public pricing pages via POST /api/check

Balanced default rules, URL only (no intent), one request per URL, 2 s pace, no sign-up, no attempt to bypass any refusal. "Read myself" = fetched the page's HTML separately and read the price/terms text.

Counts: **RIGHT 9 · WRONG 5 · COULDN'T READ 6** (corrected after a recount of the table below)

| # | URL | Verdict | My reading | Exact quote from the page |
|---|-----|---------|-----------|---------------------------|
| 1 | https://www.coursera.org/courseraplus | BLOCK ($199 upfront, annual) | **RIGHT** | "$199 for 12 months (regularly $399). Discount applied at checkout." (also "$59/month after a 7-day free trial" — no intent given, so annual plan chosen; DEMO.md's live check uses a monthly intent and expects ASK ME) |
| 2 | https://pragprog.com/titles/tpp20/the-pragmatic-programmer-20th-anniversary-edition/ | ALLOW ($39.99 one-time) | **RIGHT** | "Get all eBook formats here for $39.99 (USD)" |
| 3 | https://www.adt.com/monitoring-plans-security-services | error: refused HTTP 403 | **COULDN'T READ** | Site refused automated access (HTTP 403), same as DEMO.md's note |
| 4 | https://www.adobe.com/creativecloud/plans.html | error: refused HTTP 403 | **COULDN'T READ** | Site refused automated access (HTTP 403); differs from DEMO.md's "ASK ME couldn't find a price" |
| 5 | https://www.spotify.com/us/premium/ | ASK ($0 today, $12.99/mo, $116.91 first year) | **RIGHT** | "Try 3 months of Premium Individual for $0, then $12.99/month. Cancel anytime." |
| 6 | https://www.netflix.com/signup/planform | ASK "couldn't find a price" | **COULDN'T READ** | Fetched HTML has no prices: "Choose your plan No commitments, cancel anytime." (prices load in JS) |
| 7 | https://www.nytimes.com/subscription.html | ASK "couldn't find a price" | **COULDN'T READ** | Fetched HTML is an error shell: "An error occurred, please try again." |
| 8 | https://www.dropbox.com/plans | ASK ($9.99/mo, $119.88 first year) | **RIGHT** | "Plus … $9.99 / month" (page also shows a promo "$7.99 / month" beside it) |
| 9 | https://www.notion.com/pricing | ASK ($10/seat/mo; first year $128 incl. $8 add-on) | **RIGHT** | "Plus $10 per seat / month"; add-on "Connect a custom domain to your Site and remove Notion branding for $8/month/domain paid annually" |
| 10 | https://www.figma.com/pricing/ | ASK ($16/mo, $192 first year) | **RIGHT** | "Professional Monthly Annual Full seat $16 /mo" (annual-billing rate shown on page) |
| 11 | https://linear.app/pricing | BLOCK — "Priced by usage" + "locks you in for 12 months" | **WRONG** | "Basic $10 per user/month … Billed yearly" and "Business $16 per user/month" — not usage-based; "Billed yearly" is billing frequency, not a lock-in |
| 12 | https://www.canva.com/pricing/ | error: refused HTTP 403 | **COULDN'T READ** | Site refused automated access (HTTP 403) |
| 13 | https://www.atlassian.com/software/jira/pricing | ASK ($8.48/user/mo, $101.76 first year) | **RIGHT** | "Standard … $8.48 per user / month" |
| 14 | https://github.com/pricing | ASK ($4/user/mo; 30-day trial; $44 first year) | **WRONG** | "Team … $4 USD per user / month"; the trial is "Start free for 30 days" linking to `/organizations/enterprise_plan`, not Team — $44 = 11 × $4 assumes a trial Team does not have |
| 15 | https://vercel.com/pricing | ASK — "Priced by usage: nothing fixed is due today" | **WRONG** | "Pro … $20 /mo." (Hobby "$0 /mo"); evidence quoted a compute note, not the plan price |
| 16 | https://www.cloudflare.com/plans/ | ASK — "Priced by usage: nothing fixed is due today" | **WRONG** | "Pro … $20 /mo billed annually, or $25/mo billed monthly" |
| 17 | https://www.grammarly.com/plans | ASK ($0 today, $12/mo, $144 first year) | **RIGHT** | "Pro $12 USD Try for free … Try for $0 today" / "$0 payment today" |
| 18 | https://www.mailchimp.com/pricing/ | BLOCK — "locks you in for 12 months" | **WRONG** | "Cancel or downgrade to our Essentials or basic Free plans at any time." and "Businesses with 10,000+ contacts can save 15% on their first 12 months." — a discount period, not a 12-month commitment |
| 19 | https://www.1password.com/pricing | ASK "couldn't find a price" | **COULDN'T READ** | Fetched HTML has no dollar prices (pricing rendered client-side) |
| 20 | https://www.brinkshome.com/pricing | BLOCK (36-month commitment) | **RIGHT** | "Requires 36-month monitoring commitment." |

Notes:
- Three sites refused automated access (ADT, Adobe, Canva → HTTP 403, surfaced as 424 from `/api/check` with a clear paste/extension message). Not bypassed.
- Three sites (Netflix, NYT, 1Password) yielded no readable price; Guardrail's "couldn't find a price" ASK is the safe answer, not a false verdict.
- Accuracy on readable pages: 9 of 14 right (64%). The failure pattern is consistent: multi-plan pages where the model latches onto a feature/nav snippet or a billing-frequency word instead of the headline plan price, plus one trial attached to the wrong plan.

---

## Test framework note

Vitest (`vitest.config.ts`, 20+ test files under `tests/`) and Playwright (`playwright.config.ts`, `tests/e2e/`) are present; no bootstrap needed.
