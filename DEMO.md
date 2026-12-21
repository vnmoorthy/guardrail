# Guardrail — 10-minute live demo

## Step 0 — Reset rules first (before anything else)

Rules edited during rehearsal are saved in `data/rules.json` (gitignored) and change the verdicts below. Reset them before every run (reset also un-pauses agents and clears blocked stores, trusted stores and the monthly total) — in the app (Rules → **Reset to defaults** → **Reset**) or from a terminal:

```bash
cd "/path/to/guardrail"
curl -s -X POST http://localhost:3000/api/rules/reset
curl -s http://localhost:3000/api/rules
```

Expected: `monthly_budget_usd: 100`, `allow_subscriptions: "ask"`, `max_commitment_months: 1`, `block_if_early_termination_fee: true`, `max_added_fees_percent: 10`, `require_trial_reminder: true`.

Then clear the activity log (it holds test entries from the build and reviews, such as `shop.example.com` and `nytimes.com`, which shouldn't appear on screen): **Activity → Clear log → Clear log**, or:

```bash
curl -s -X DELETE http://localhost:3000/api/log
curl -s http://localhost:3000/api/log     # → {"entries":[]}
```

**How to run the app:** use `npm run dev` (it deletes `.next` first via `predev`). **Never run `npm run build` against a live dev server** — in Next.js 16 a build and a running `next dev` share `.next` and the dev server can crash with a Turbopack panic (review finding F9). If you want a production build, stop the dev server first, then `npm run build && npm start`.

Server check:

```bash
curl -s http://localhost:3000/api/health
# → {"ok":true,"keyConfigured":true,"model":"accounts/fireworks/routers/glm-5p3-flash-ultrafast","version":"0.1.0"}
```

## Pre-flight (2 minutes before the clock starts)

- Terminal 1: `npm run dev`, wait for **Ready**. Leave it running.
- Chrome at `http://localhost:3000`. Pre-open tabs: `/rules`, `/activity`, `/connect`.
- Chrome extension loaded and pointed at `http://localhost:3000` (one-time setup in §4).
- Claude Code logged in; `claude mcp list` shows `guardrail … ✔ Connected` (one-time setup in §3).
- Optional offline backup: run `npm run demo` in a second terminal and leave the table visible; take a screenshot of one verdict card.

## Run sheet

| Time | Step | What the audience sees |
| --- | --- | --- |
| 0:00–0:30 | Frame the problem | "Checkout pages hide the catch; agents buy without reading it." |
| 0:30–4:00 | §1 Web app: Coursera Plus first, then the other chips + a live URL | ASK ME, BLOCK, ALLOW with evidence quotes |
| 4:00–5:30 | §2 Rules page: change a rule | Same page flips ALLOW → BLOCK |
| 5:30–7:30 | §3 MCP in Claude Code | Agent calls `check_purchase` and stops |
| 7:30–8:45 | §4 Chrome extension on a real page | Verdict inside the popup |
| 8:45–9:30 | §5 Activity log | Web + agent + extension checks in one place |
| 9:30–10:00 | §6 Close | Rules engine, evidence, limitations |

---

## §1 Web app check (0:30–4:00)

Open `http://localhost:3000`. Hero: **"Your money rules, enforced on every AI agent."**

### The three example chips

Under the checker, click each chip under **"Or try a saved real page"**. Each chip fills **Paste text** with a verbatim excerpt from a real page (fetched 2026-12-20T23:26:54Z) and runs the check. Verdicts are deterministic; measured 3× with `npm run demo` on Dec 20, 2026, 15:27–15:29 PST.

1. **Coursera Plus pricing** (`coursera.org`) → **ASK ME** — the main demo; start here.
   - "This is a recurring subscription (monthly billing) at $59.00 — your rules say to ask before subscribing."
   - "Free trial converts to paid: 7-day free trial, then $59/month after trial ends — set a reminder before it ends."
   - Costs: due today **$0.00**, recurring **$59.00/month**, first-year estimate **$708.00**. A **Download trial reminder (.ics)** button appears.
   - `npm run demo` on Dec 20, 2026: ASK ME, 0.62–0.77 s.
2. **ADT Pro Install monitoring plans** (`adt.com`) → **BLOCK**, every time.
   - The block always includes "This locks you in for 36 months; your maximum commitment is 1 month." — quote: *"Req. min $599 pro installed system purchase and 36 mo. pro monitoring plan at $59.99/mo."* — and the early-cancellation fee.
   - Costs, the same on every run: due today **$599.00** (the required pro installed system purchase), recurring **$49.99/month**, first year **$1,198.88** ("$599.00 required purchase today + 12 × $49.99"), plus the spending-limit reason "Charges $599.00 today — above your spending limit of $100 per purchase." "How do I get out?" shows "There is a fee for cancelling early." and no cancel method (the page doesn't say how to cancel).
   - 12 live runs on Dec 20, 2026 (`log: false`): identical decision, costs, early-fee reason and cancel method in all 12; 0.65–1.16 s. The list of "other catches" can still vary.
3. **The Pragmatic Programmer, 20th Anniversary Edition (ebook)** (`pragprog.com`) → **ALLOW**
   - "Within your rules: $39.99 today, one-time", plus one fine-print note, "No discounts allowed" (quote: *"This title is not eligible for any sales, coupons, or other discounts."*). The note never changes the verdict. Costs: due today **$39.99**, recurring **None** (One-time purchase), first-year **$39.99**.
   - Demo-script latency 0.45–0.87 s.

Talk track: the model (Fireworks `glm-5p3-flash-ultrafast`) only *extracts* terms with verbatim quotes; each quote is checked against the page text, and plain TypeScript rules decide the verdict — same terms, same answer.

### Live URL check

Switch the checker to the **Page URL** tab, paste a URL, optionally type an intent, click **Check before I pay**. Measured on Dec 20, 2026:

| URL | Intent | Expected | Measured latency |
| --- | --- | --- | --- |
| `https://www.coursera.org/courseraplus` | `start the Coursera Plus monthly free trial` | **ASK ME** (subscription $59/mo + 7-day trial); the live page also shows the annual plan, and if the model prices that one the answer is **BLOCK** (charged up front, over $100) | 1.5–2.1 s |
| `https://pragprog.com/titles/tpp20/the-pragmatic-programmer-20th-anniversary-edition/` | `buy the Pragmatic Programmer ebook` | **ALLOW** ($39.99 one-time) | 1.1–1.9 s |

Do **not** promise a fixed speed: the live card shows the real `latency_ms`, and the review measured 1.0–3.2 s per check over HTTP on the same day. The saved example chips are the reliable version if a live site is slow.

> **adobe.com and adt.com refuse automated reading (HTTP 403).** Checking them by URL fails to read the page, and the checker opens **"Can't read this page?"** with a paste box. To demo either: open the page in Chrome and use the **extension**, or select the page text (⌘A / Ctrl+A), copy, and use **Paste text**. The ADT chip uses text saved from that page earlier.

---

## §2 Rules page: change a rule → verdict changes (4:00–5:30)

1. Click **Rules** in the nav (`/rules`).
2. Change **Spending limit per purchase** from `100` to `25`.
3. Click **Save rules** → toast: *"Rules saved — every new check uses them"*.
4. Click **Check** in the nav (`/`) and click the **The Pragmatic Programmer…** chip again.
   - Expected: **BLOCK** — *"Costs $39.99 — above your spending limit of $25 per purchase."* (verified with the live model)
5. Click **Rules** → **Reset to defaults** → confirm **Reset** → toast *"Reset: default rules, agents un-paused, store lists and monthly total cleared"*.
6. Back on **Check**, the PragProg chip is **ALLOW** again. (Or run the Step 0 `curl` reset.)

Alternative flips (also verified):

- Coursera chip: set **Subscriptions** to **Allow** and switch **Ask before free trials** off → Save → **ALLOW** (then reset).
- ADT chip: stays **BLOCK** under the default and Strict rules. (Loosening it to ASK ME depends on which figures the model reads as due today, so don't use it as a flip.)

Edits go to `data/rules.json` (gitignored), so the git tree stays clean.

---

## §3 MCP in Claude Code (5:30–7:30)

One-time setup (run in a terminal — quote the paths, they contain spaces):

```bash
cd "/path/to/guardrail"
claude mcp add guardrail -- "/path/to/guardrail/node_modules/.bin/tsx" "/path/to/guardrail/mcp/server.ts"
claude mcp list
```

Expected: `guardrail: …/tsx …/mcp/server.ts - ✔ Connected`. (`claude mcp add` defaults to local scope for the current folder; add `-s user` to make it available everywhere. The same values are on the app's **Connect** page.)

Start Claude Code in the repo folder (`claude`) and type:

> **Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus**

Expected (checked live against the Guardrail server on Dec 20, 2026):

- Claude calls `check_purchase` with `url: "https://www.coursera.org/courseraplus"` and the intent.
- With the **Balanced** rules (the defaults) the tool returns **DECISION: ASK ME — coursera.org**: *"This is a recurring subscription (monthly billing) at $59.00 — your rules say to ask before subscribing."* and *"Free trial converts to paid: 7-day free trial, then $59/month after trial ends — set a reminder before it ends."*, each with a quote from the page. Claude stops and asks you.
- Switch the Rules page to **Strict** and ask again: **DECISION: BLOCK** — *"Costs $59.00 a month — above your spending limit of $50 per purchase."* and *"…your rules block subscriptions."* Then reset to Balanced.

**ADT and Adobe are not live MCP examples.** adt.com and adobe.com refuse automated requests (HTTP 403), so a live `check_purchase` on either URL can't read the page. Use Coursera Plus as the live agent demo; the ADT chip on the home page uses text saved earlier from that page and answers **BLOCK** every time (36-month commitment, early-cancellation fee).

If someone asks "why can't the agent just raise the limit?": ask Claude to set the spending limit to $5,000. `update_rule` answers that agents can only make rules stricter and sends the user to the Rules page.

Optional — `compare_options`:

> **Compare the ADT monitoring plan with Brinks Home.**

Not recommended live: adt.com refuses automated reading (403), so the ADT side comes back as a page Guardrail couldn't read. Use the Coursera prompt above as the live test.

Every MCP check is logged with source `mcp` and shows up in Activity as **AI agent**.

---

## §4 Chrome extension on a real page (7:30–8:45)

One-time setup (do it before the demo):

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose `/path/to/guardrail/extension`.
3. The **Extension settings** page opens. Server address is `http://localhost:3000` — click **Test connection** (expect success), then **Save**.
4. Pin Guardrail from the puzzle-piece menu.

On stage:

1. Open a real pricing page in Chrome, e.g. `https://www.coursera.org/courseraplus` (or the PragProg ebook page). The extension is also the way to check adt.com or adobe.com, which refuse automated reading by URL.
2. Click the **Guardrail** icon in the toolbar. The popup shows the site, a **"What are you buying?"** field (optional), and **Check this page**.
3. Type an intent (e.g. `start the Coursera Plus monthly free trial`) and click **Check this page** (the button changes to *"Reading the fine print…"* with a live timer).
4. Expected verdict in the popup:
   - Coursera Plus → **ASK ME**: recurring subscription ($59/month) and 7-day free trial converts to paid; **Copy summary**, **Download trial reminder (.ics)** (when a trial is found), **Approve anyway**, **Check another**.
   - ADT monitoring plans → **BLOCK**: 36-month commitment and early cancellation fees (costs vary by run; don't quote them).
   - PragProg ebook → **ALLOW**: $39.99 one-time.
5. On pages whose address looks like a checkout/pricing/subscribe page, a small **"Guardrail: check before you pay"** pill appears in the corner; clicking it opens the popup and runs the check. It can be turned off in Extension settings.

The extension reads the page's visible text **and** any options already ticked or selected (pre-ticked add-ons are a classic catch) and sends `source: "extension"`, so the check appears in Activity as **Extension**.

> Honest caveat: a live page's verdict depends on what is visible in that browser tab. If a live page gives a surprise, fall back to the saved example chip — the snapshots are the fixed, repeatable version. (Extension end-to-end in Chrome was not exercised by the demo-doc lane; do one dry run before going on stage.)

---

## §5 Activity log (8:45–9:30)

Open `http://localhost:3000/activity` (**Activity** in the nav).

Expected: every check from this demo, newest first — **Web** checks (the three chips and the live URL), **AI agent** checks (the MCP `check_purchase` / `compare_options` calls), and the **Extension** check. Each row shows time, site, decision badge, price, intent, latency and source. Only the verdict is stored, never the page content.

- Filter chips: **All / Allow / Ask me / Block / Approved anyway**.
- The list refreshes every 5 seconds, so agent and extension checks appear without reloading.
- Optional override: on a BLOCK card click **Approve anyway** → toast *"Approved — your override is in the activity log"* → Activity shows an **Approved** row and the **Approved anyway** filter counts it. The original check is unchanged.
- Clear for the next run: **Clear log** → confirm **Delete all N entries?** → **Clear log** (or `curl -s -X DELETE http://localhost:3000/api/log`).

---

## §6 Close (9:30–10:00)

- One set of rules, enforced everywhere: web, Claude Code via MCP, Chrome extension — one shared rules file and one activity log.
- The AI reads and quotes; plain code decides. Quotes that can't be found on the page are flagged, never shown as evidence.
- Limitations: guidance, not financial or legal advice; it can misread a page; sites that refuse automated reading (adobe.com, adt.com: 403) need the extension or pasted text.
- CLI proof: `npm run demo` runs the three saved examples and prints the verdict table (demo checks are not written to the activity log).

---

## Fallback plan

| What fails | Do this instead |
| --- | --- |
| **Wi-Fi is down entirely** | The LLM call needs the internet, so live checks won't run. Show the pre-captured `npm run demo` output and the screenshot of a verdict card, and walk through the evidence quotes and rules engine in the UI/activity log (both render without the internet once the page is loaded). |
| **A live site is slow or blocks fetching** (403 like adobe.com and adt.com, timeout) | Use the saved example chip, the extension on the open page, or **Paste text**: press ⌘A / Ctrl+A on the page, copy and paste. |
| **A check is slow** | It retries once on timeout; measured 0.45–3.3 s on Dec 20, 2026. Wait, or click the chip again. |
| **`npm run dev` crashes or port 3000 is dead** | Ctrl-C, then `npm run dev` again (`predev` clears `.next`). Never run `npm run build` while the dev server is live. |
| **MCP not connected in Claude Code** | `claude mcp list`; re-run the `claude mcp add` command in §3 (check the quoted paths), restart `claude`. Or show the same call with curl: `curl -s http://localhost:3000/api/check -H 'content-type: application/json' -d '{"url":"https://www.coursera.org/courseraplus","intent":"Start the Coursera Plus free trial for me"}'` → `"decision":"ASK"` (Balanced rules). |
| **Extension won't load or can't read the tab** (e.g. `chrome://`, Web Store, PDF) | Use the web app's **Page URL** or **Paste text** tab — same API, same verdict card. The popup explains restricted pages instead of showing a raw error. |
| **Verdicts look wrong** | You probably have leftover rules from rehearsal: run the Step 0 reset and check `curl -s http://localhost:3000/api/rules` shows the defaults. |
| **Activity log cluttered with test entries** | Clear it (Activity → Clear log, or `curl -s -X DELETE http://localhost:3000/api/log`) before starting. |

---

## Measured results — Dec 20, 2026 (PST)

`npm run demo` (three runs 15:27–15:29 PST, a fourth after the final fixes), 3/3 expected every run:

| Example | Verdict | Top reason | Latency |
| --- | --- | --- | --- |
| 02-free-trial-coursera-plus | ASK ME | Recurring subscription (monthly) at $59.00 | 624 / 711 / 705 / 766 ms |
| 01-annual-contract-adt-monitoring | BLOCK | Locks you in for 36 months (max 1) | 934 / 650 / 1102 / 966 ms |
| 03-one-time-purchase-pragprog | ALLOW | Within your rules: $39.99 today, one-time | 450 / 474 / 866 ms |

Live URL checks (two runs each, `runCheck` directly, 15:30 PST): Coursera Plus (monthly intent) ASK ME 2148 / 1459 ms; PragProg ALLOW 1922 / 1142 ms. Later that day adt.com and adobe.com began answering automated requests with 403, so they are no longer live URL examples.

The three examples are verbatim excerpts of real public pages fetched with curl (browser User-Agent, redirects followed) on 2026-12-20T23:26:54Z; each file's header carries its source URL and fetch time.
