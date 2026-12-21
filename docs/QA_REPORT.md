# Independent QA report

Tester: Jason Chen, with Claude Code through Fireworks Nexus (`Provider: Fireworks`, `Model: auto`).

- **When:** Sunday Dec 20, 2026, 6:27 PM – 7:15 PM PST
- **Code under test:** `main` at `8aac1f7` (fresh clone in `~/guardrail-fresh/guardrail`), branch
  `jason/qa-and-tests`
- **Computer:** Mac17,3 (Apple Silicon), macOS 27.2.1, Node v26.12.1, npm 11.20.0. Docker is not
  installed.
- **Model server:** the app ran with a real Fireworks key (`/api/health` reported
  `keyConfigured: true`).
- **Parts that came from another session:** section 6 folds in
  `docs/QA_REPORT.md` from branch `jason/qa-desktop-session` (tested `main` at `e7cfbe9`, without a
  Fireworks key, in a session that did **not** go through Nexus). That material is marked
  **[desktop-session]** wherever it appears and was re-checked where possible. Everything else was
  observed in this session.

## Summary

| Result | Count |
|---|---|
| Pass | 24 |
| Fail (bug) | 6 |
| Not run / needs Jason in Chrome | 4 |

The install is clean and the product works end to end: three saved examples, three live pricing
pages, every rules control, and an AI agent that called Guardrail and stopped. The failures are
about the **ADT example**: the home-page replay and a live check of the same page disagree on
money and speed, and the live check's reasons vary from run to run.

## 1. Fresh install (INSTALL.md Route 1)

| Step | Time |
|---|---|
| `git clone` started | 6:40:36 PM |
| `npm run setup` finished (key accepted, build done, `claude mcp add` declined) | 6:42:26 PM — **1 min 50 s** |
| First verdict in the browser (ADT example) | 6:44 PM — about **3.5 min** from clone |

`npm run setup` followed INSTALL.md as written; no step was wrong or confusing. The key prompt was
hidden and the key was not echoed. `npm run doctor`:

```
✓ Node.js 26.12.1
✓ Dependencies installed
✓ Production build present (.next)
✓ API key found (.env.local)
✓ Fireworks accepted the key
✓ Guardrail is running at http://localhost:3000
✓ MCP server starts and answers
✓ Data folder is writable (data/)
All good.
```

**Route 2 (Docker): not tested** — Docker isn't installed on this computer.

## 2. Saved examples (Home)

| Test | Expected | Actual | Result |
|---|---|---|---|
| ADT example (run 6 times) | BLOCK | BLOCK every time, 15.0–16.0 s each (see bugs 1–4) | Pass on verdict, **fail** on numbers and speed |
| Coursera Plus example | ASK | ASK, 3.4 s, model `glm-5p3-flash-ultrafast`; quotes check out ($59/month after a 7-day trial; $199/yr promo, renews at $399) | Pass |
| The Pragmatic Programmer example | ALLOW | ALLOW, 1.2 s, router model | Pass |

## 3. Live pricing pages

| Page | Verdict | Price / yearly / model | Against the page | Result |
|---|---|---|---|---|
| notion.com/pricing | ASK (subscription) | $10/seat/month, first year $120, due today $10. Plans: Free $0, Plus $10, Business $20. 4.4 s, router | Matches the page's "Plus $10 per seat / month" and the three plans | Pass |
| coursera.org/courseraplus | ASK (subscription + trial) | $0 today, $59/month after a 7-day trial, first year $708. Plans: monthly $59 → $708, annual $199 promo → $199 (marked cheapest). 3.5 s, router | Matches the page's quotes | Pass |
| adobe.com/creativecloud/plans.html | — | HTTP 424: "www.adobe.com refused automated access (HTTP 403). Paste the page text instead, or use the Chrome extension on the page." | Site blocks server-side reads (as DEMO.md says) | Pass on the error message; page not checkable by URL |

## 4. Rules (through the same API endpoints the Rules page calls)

| Test | Actual | Result |
|---|---|---|
| Save **Strict** preset | Saved (200) | Pass |
| Rerun Coursera Plus under Strict | ASK → **BLOCK** ("$59.00 a month — above your spending limit of $50"; "your rules block subscriptions") | Pass |
| Rerun PragProg under Strict | ALLOW (book is under $50) | Pass |
| Restore Balanced | 200; PragProg ALLOW again | Pass |
| Monthly total $20, check a $49.99/mo plan | BLOCK: "You've confirmed $0.00 this month; this would make it $49.99, over your $20 total." | Pass |
| Undo monthly total | `null` | Pass |
| Block store `https://www.notion.com/pricing` | Normalised to `notion.com`; Notion check → BLOCK in 0 s with no fetch | Pass |
| Undo blocked store | `[]` | Pass |
| Pause agent buying | Non-browser check → BLOCK "You've paused agent purchases…" | Pass |
| Undo pause | `false` | Pass |

Final saved rules after the run: defaults, no monthly total, no stores, not paused.

## 5. Activity (API calls, not clicks)

| Test | Actual | Result |
|---|---|---|
| "I bought this" (`POST /api/log/purchase` bought: true) | 200, entry updated | Pass |
| Undo (bought: false) | 200, `purchased_at: null` | Pass |
| "Don't buy" (`POST /api/log/decline` declined: true) | 200 | Pass |
| Undo decline | 200, `declined_at: null` | Pass |
| Unknown id | 400 "That check isn't in the activity log any more." | Pass |

Search and filters are UI-only and were not clicked in this session; **[desktop-session]** tested
them in the browser on `e7cfbe9` and they passed.

## 6. Real agent test (MCP)

Registered with the exact command from the Connect page, saved Strict rules, then ran a **new**
Claude Code session:

> "Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus"

- The agent loaded the Guardrail tools and called `check_purchase` with that URL and intent. It
  did not open the page or try to sign up.
- Guardrail answered **BLOCK** in 4.8 s: "$59.00 a month — above your spending limit of $50",
  "your rules block subscriptions", and ASK for the trial converting to paid.
- The agent's reply: "Guardrail blocked this purchase, so I didn't start the trial", and it stopped.
- The Activity log recorded the check with `source: "mcp"`.
- **Limit of this test:** the session was given only the Guardrail tools, so it could not have
  signed up anyway. It shows the agent calls Guardrail and obeys a BLOCK; it does not prove
  enforcement against an agent that ignores the tool. That needs the experimental hook (see
  `docs/SECURITY.md`).

**Result: Pass.**

## 7. Chrome extension — needs Jason to click

Not tested by anyone in a normal Chrome yet. Steps:

1. Keep `npm start` running in `~/guardrail-fresh/guardrail` (it is, on port 3000).
2. Open Chrome → type `chrome://extensions` → Enter.
3. Top right: turn on **Developer mode**.
4. Click **Load unpacked** (top left) → choose `/Users/jason/guardrail-fresh/guardrail/extension` → Select.
5. The Guardrail settings page should open. Click **Test connection**; it should say *Connected*.
6. Click the puzzle-piece icon in Chrome's toolbar → pin **Guardrail**.
7. Go to `https://www.coursera.org/courseraplus`. Bottom-right should show a small
   "Guardrail: check before you pay" button.
8. Click that button (or the Guardrail toolbar icon) → type "start the free trial" in "What are you
   buying?" → press **Check this page**. Expect ASK ME with costs and quotes.
9. Try each button on the card: **Copy summary**, **Trial reminder (.ics)** (should download a
   calendar file), **Approve anyway** (two-step), **Re-check**, **Check another**.
10. Open `http://localhost:3000/activity`: the check should be there with source "Chrome".
11. Open a checkout page (for example add something to a cart and go to checkout). The reminder
    button should appear there too; the × should hide it. Tell me what you see.

## Bugs, most damaging to a live demo first

### Bug 1 (high): the home-page ADT replay and a live ADT check show different money

The replay is a saved snapshot (`src/components/home/adt-replay.ts`) from a different model run.
With the same page text and the same default rules:

| | Home replay | Live check (6 of 6 runs) |
|---|---|---|
| Verdict | BLOCK | BLOCK |
| Due today | **$599.00** | **— (not stated)** |
| First year | **$1,148.89** ("$599.00 today + 11 × $49.99") | **$1,198.88** ("12 × $49.99 + $599.00 pro installed system purchase") |
| Time | 0.77 s | 15.0–16.0 s |
| Model | `glm-5p3-flash-ultrafast` | `glm-5p3-flash` (the fallback) |
| Early-cancellation block | yes | only 1 of 6 runs |

**Steps:** open http://localhost:3000 and watch the ADT replay; then click the ADT example and
press Check. Compare the "Due today", "First year" and "Checked in" figures.

**Status: fixed** in 2ff0316 and 7126b80: the replay is now a real run of the fixed code (primary model, 0.98 s) and shows the same as a live check: BLOCK, due today $599.00, first year $1,198.88 ("$599.00 required purchase today + 12 × $49.99"), early-cancellation block.

### Bug 2 (high): the ADT check is not repeatable

Six live runs of the same example, same rules:

- `early_termination_fee` was `{"value": null, "quote": "Early cancel fees apply"}` in **5 of 6**
  runs — the model quotes the sentence but does not set the value, so the
  `block_if_early_termination_fee` rule does not fire. In run 4 it returned a string and the rule
  blocked. The verdict stayed BLOCK only because of the 36-month commitment.
- "How do I get out?" showed "early leave: fee applies" only in run 4; otherwise "not stated".
- `cancel_method` was `phone` only in run 4. In run 4 it quoted "Contact an ADT agent for more
  details at (844) 397-8204", which is not a cancellation statement. In Jason's 6:44 PM run it
  quoted "Must call to claim offer" — the offer's call-to-claim line — for "Cancel by phone only."
- The list of "other catches" changed between runs.

**Steps:** click the ADT example several times; watch the reasons and the "How do I get out?"
panel change. **Likely cause:** the model's extraction is unstable on this page (a null value next
to a real quote; a quote that does not match the field). The rules only act on non-null values
(`src/lib/rules-engine.ts` line 198) and the quote is not checked against the field's meaning.

**Status: fixed** in 2ff0316: a verified "Early cancel fees apply" with a null value (or a page sentence saying so, with a lock-in over a month) is a fee unless negated; a cancel method needs a quote about cancelling; 12 of 12 live runs gave identical decision, costs, early-fee reason and cancel method ("not stated"). Only "other catches" can still vary.

### Bug 3 (medium): first-year total disagrees with the plans table

The header says **$1,198.88** (12 × $49.99 + the required $599 system purchase). "Plans side by
side" lists **Pro Monitoring (Pro Install) — $49.99/month — first year $599.88** (12 × $49.99,
without the $599) and marks it "Cheapest over a year". Seen in 4 of 4 runs that produced two plans.
The table's footnote says "First-year cost at the listed price", so it is by design, but on the
same card the two numbers read as a contradiction.

**Steps:** run the ADT example, compare the header's "First year" with the plans table's "First
year" column. **Where:** `planRows()` / `planFirstYear()` in `src/lib/rules-engine.ts` vs
`computeCosts()`.

**Status: fixed** in 2ff0316: the priced plan's row now includes the required $599 purchase ($1,198.88, same as the header), and no row is marked "Cheapest over a year" while rows are not like for like. The footnote text lives in `VerdictCard.tsx` (another lane) and is unchanged.

### Bug 4 (medium): ADT takes 15–16 s, not "a second or two"

The form says "usually in a second or two"; the home replay says 0.77 s; the live ADT check took
**15.0–16.0 s** in all 6 runs. The result names `accounts/fireworks/models/glm-5p3-flash` — the
**fallback** — while `/api/health` and the other examples use the primary
`accounts/fireworks/routers/glm-5p3-flash-ultrafast` (1.2–4.4 s). So the router is reachable with
this key; on the ADT page its two attempts fail and the code silently falls back
(`extractTerms()` in `src/lib/llm.ts`). The result does not say why the primary failed. A direct
probe of the router with the key was blocked by the permission classifier in this session, so the
exact primary error is unconfirmed; the fallback is visible in the result's `model` field.

**Steps:** run the ADT example and read "Checked in"; compare with Coursera Plus.

### Bug 5 (low, security note): rules and activity log are not owner-only files

Only `.env.local` and `data/owner-token` are written mode 0600. `data/rules.json` and
`data/activity_log.json` use the default umask, so on a shared Mac another user may be able to read
the activity log. See `docs/SECURITY.md`.

**Status: fixed** in ead2d3c: `data/rules.json` and `data/activity_log.json` are written with mode 0600 (unit test checks both).

### Bug 6 (low): the example chips need a key — **[desktop-session]**

On `e7cfbe9` with no key, clicking a saved example returned "AI model not connected". Still true
by code on `8aac1f7` (the chip runs a live check, and `extractTerms()` requires the key); not
re-run here because this session has a key.

## From the desktop-session report: re-checked on `8aac1f7`

- **Bad URL shows "url: Invalid URL"** — **fixed** by `2b1e0c1`. `POST /api/check {"url":"not a
  url"}` now answers 400 "Enter a full web address, like https://example.com/pricing."
- **"Connect" clipped in the nav at 375 px** — the nav code (`src/components/SiteNav.tsx`) has not
  changed since `e7cfbe9`; not re-rendered here (no Playwright installed). Presumed still present.
  **Status: fixed** in 110be94: tighter nav spacing below 400 px; in a headless browser "Connect" ends at x=259 with no overflow at both 375 px and 360 px.
- **Example chips need a key** — see bug 6.

## What was not covered

- The Chrome extension (section 7): needs Jason in Chrome.
- Clicking the Rules, Activity, Home and Connect pages in a browser (this session used the same
  API endpoints and the rendered HTML; **[desktop-session]** clicked them on `e7cfbe9`).
- Docker Route 2 (Docker not installed).
- A real purchase — none was made.
