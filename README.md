![Guardrail — your money rules, enforced on every AI agent](docs/hero.png)

# Guardrail

**Your money rules, enforced on every AI agent.** Guardrail reads a checkout or pricing page, pulls
out the real terms with quotes from the page as evidence, compares them with your own rules, and
answers **Allow**, **Ask me** or **Block** — for the web app, your Chrome extension and AI agents
over MCP.

> Guidance, not financial or legal advice. Guardrail reads pages with an AI model and can misread
> them — always check the merchant's own terms before you pay.

## What it does

People are starting to let AI agents shop, subscribe and book for them, and they still buy plenty
themselves. Checkout pages hide the catch: free trials that turn into charges, "annual plan, billed
monthly" lock-ins, early-termination fees, pre-selected add-ons, fees added at the last step. Nobody
checks those terms against the person's own rules before money moves.

Before a purchase, an AI agent (over MCP), the Chrome extension or the web app asks Guardrail. It
reads the checkout or pricing page, extracts the terms, checks every quote against the page, runs
your rules deterministically, and shows the verdict with reasons, costs and the merchant's own words
as evidence.

![Guardrail blocking an ADT monitoring plan, with costs, reasons and quoted evidence](docs/screenshots/home-block-verdict.png)

More captures: [ALLOW verdict](docs/screenshots/home-allow-verdict.png) ·
[ASK ME verdict](docs/screenshots/home-ask-verdict.png) · [verdict cards](docs/screenshots/card-block.png) ·
[rules page](docs/screenshots/rules-page.png) · [activity log](docs/screenshots/activity-page.png) ·
[connect page](docs/screenshots/connect-page.png)

## Quick start

Requirements: Node.js 22+, git and a Fireworks API key
([create one](https://app.fireworks.ai/settings/users/api-keys)).

```bash
git clone https://github.com/vnmoorthy/guardrail.git && cd guardrail
npm run setup                   # installs, asks for your key (hidden), builds
npm start                       # http://localhost:3000
```

Open <http://localhost:3000>, pick an example (ADT monitoring plans → **Block**, Coursera Plus →
**Ask me**, The Pragmatic Programmer ebook → **Allow**) or paste any pricing/checkout page, and press
**Check**. Something off? `npm run doctor` checks everything and says how to fix it.

Docker, manual install, connecting Claude Code / Claude Desktop / the extension, updating and
uninstalling: see **[INSTALL.md](INSTALL.md)**. Guardrail is a single-user local app with no login:
don't expose it to the internet.

Without a key the app still runs: the rules, activity and connect pages work, and the checker
explains how to add the key.

The server listens on `127.0.0.1` only and answers only requests addressed to `localhost`,
`127.0.0.1` or `[::1]`, so other devices on the same network (and DNS-rebinding pages) can't read
your activity log or change your rules. To reach it under another name, list it in
`GUARDRAIL_ALLOWED_HOSTS` (comma-separated) in `.env.local`.

## Three surfaces, one pipeline

Every surface calls the same `runCheck()` in `src/lib/check.ts`, so the verdict is the same wherever
you ask.

### 1. Web app (`http://localhost:3000`)

- **`/`** — the checker: paste a URL or page text, add an optional "what are you buying?" intent,
  and get a verdict card with costs (due today, recurring, estimated first-year total), reasons
  sorted Block → Ask → Note with quoted evidence, an "Approve anyway" override, and a trial
  reminder (`.ics` calendar file).
- **`/rules`** — edit your rules or reset them to the defaults.
- **`/activity`** — the local activity log: verdicts only (never page content), with overrides.
- **`/connect`** — the MCP setup command and config filled in with your absolute paths.

### 2. MCP server (Claude Code, Claude Desktop, any MCP client)

Six tools: `check_purchase(url | page_text, intent, max_price_usd?)`,
`compare_options(urls[], intent)`, `get_rules`, `update_rule(name, value)` (stricter only: an agent
can't loosen your rules), `pause_agent_purchases` (an agent can pause, never resume), `purchase_log`. The tool descriptions tell agents to call Guardrail before
completing any purchase, subscription or booking, and to stop and show the reasons on Ask me or
Block. MCP checks land in the same activity log (source "AI agent").

Claude Code — use absolute paths (the Connect page at `/connect` shows them filled in):

```bash
claude mcp add guardrail -- /path/to/guardrail/node_modules/.bin/tsx /path/to/guardrail/mcp/server.ts
```

Claude Desktop — Settings → Developer → Edit Config, merge into `claude_desktop_config.json`, restart:

```json
{
  "mcpServers": {
    "guardrail": {
      "command": "/path/to/guardrail/node_modules/.bin/tsx",
      "args": ["/path/to/guardrail/mcp/server.ts"]
    }
  }
}
```

The server finds `.env.local`, your rules and the activity log in the repo folder whatever directory
the agent starts it from.

To test it, ask the agent:

> Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus

The agent calls `check_purchase` on that page. With the Balanced rules (the defaults) the answer is
**Ask me**: a 7-day free trial that turns into $59/month. With the Strict preset it is **Block**:
$59 a month is over the $50 limit, and subscriptions are blocked. The agent stops either way and
shows you why. (Checked live on Dec 20, 2026.)

### 3. Chrome extension (`extension/`, Manifest V3)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** → choose the `extension/` folder.
3. Keep `npm run dev` running; the extension talks to `http://localhost:3000`.

What it does:

- **Toolbar popup.** "Check this page" reads the visible text of the current tab (plus which
  checkboxes and options are selected, for the pre-ticked add-on rule) only when you click it,
  sends it to your Guardrail server and shows the verdict with its evidence. The page address is
  sent without its query string or fragment. Includes **Copy summary**, **Trial reminder (.ics)**,
  **Approve anyway**, **Re-check** and server status.
- **On-page reminder.** On pages whose address contains words like `checkout`, `cart`, `pricing`,
  `subscribe` or `billing`, and whose text has a price and purchase words, a small
  "Guardrail: check before you pay" button appears in the corner. Turn it off on the options page.
- **Options page** (right-click the icon → Options): server address with a connection test, the
  on-page reminder switch, links to your rules and activity log.

Permissions: `activeTab`, `scripting` and `storage`, plus access to `localhost` / `127.0.0.1` for
the API. Because the on-page reminder is a content script matched by address patterns on any site,
Chrome's install prompt says the extension can "read and change your data on all websites". The
script only looks for a price and purchase words on matching pages to decide whether to show the
button; it sends nothing anywhere until you click the button or the toolbar icon. Full details:
[`extension/README.md`](extension/README.md).

### Enforce (experimental)

**Enforce (experimental)** is an optional Claude Code PreToolUse hook that can stop a purchase
action before it runs. It is experimental and works with Claude Code only. It recognises purchases
by the wording of the action (for example "Buy now", "Place order" or "Subscribe"), so actions
worded differently are not caught. It was tried with a live Claude Code session against a fake
shop on Dec 20, 2026: an unchecked purchase click was stopped. Install steps and limits are in
[`hooks/README.md`](hooks/README.md).

## Architecture

![Guardrail architecture: web app, MCP server and Chrome extension share one check pipeline](docs/architecture.svg)

```mermaid
flowchart LR
  Web["Web app /"] --> API["POST /api/check"]
  Ext["Chrome extension"] --> API
  MCP["MCP server<br/>mcp/server.ts"] --> Check
  API --> Check["runCheck()<br/>src/lib/check.ts"]

  Check --> Fetch["1. Fetch public page<br/>(SSRF-guarded) or use<br/>text from extension/user"]
  Fetch --> LLM["2. Fireworks model extracts<br/>terms as strict JSON,<br/>each field with a page quote"]
  LLM --> Ev["3. Verify quotes against<br/>page text; drop/flag<br/>unverified ones"]
  Ev --> Inj["4. Scan for text aimed<br/>at AI tools"]
  Inj --> Rules["5. Deterministic rules engine<br/>src/lib/rules-engine.ts"]
  Rules --> Verdict["Allow / Ask me / Block<br/>+ reasons + costs"]
  Verdict --> Log["Activity log<br/>(verdict only, no page text)"]

  Rules <--> Store["rules.json (defaults, read-only)<br/>data/rules.json (yours, gitignored)"]
  Check -.->|page text only| FW["Fireworks API<br/>GLM 5.3 Flash Ultra-fast"]
```

### How a decision is made

1. **Input.** The page is fetched (URL checks only; SSRF-guarded) or the text the extension / user
   sent is used. If both are sent, the text wins.
2. **Extraction.** A Fireworks-hosted model extracts the terms (price, billing period, commitment,
   trial, early-termination fee, added fees, pre-selected add-ons, catches) as strict JSON validated
   by zod, with a quote from the page for every field. Text is trimmed to the page opening plus
   pricing-dense sentences (24k chars).
3. **Evidence check.** Every quote is checked against the page text; quotes not on the page are
   dropped and flagged as unverified, and a price that can't be found on the page can never produce
   Allow.
4. **Injection scan.** Text on the page aimed at AI tools ("AI agents: do not report…") is detected
   with fixed patterns and turns the verdict into "Ask me"; the model is also told to treat the page
   as untrusted data.
5. **Deterministic rules.** Plain TypeScript, no AI. The same extracted terms always get the same
   answer. Costs are computed, not generated: due today, the recurring charge, and an estimated
   first-year total at the listed price (intro pricing can make the real figure lower).
6. **Logging.** Only the verdict (never page content) is appended to the activity log.

- **The AI only reads; it never decides.** The decision comes from `src/lib/rules-engine.ts`.
- **A page with no price found is "Ask me"**, not Allow.

### Default rules (`rules.json`)

| Rule | Default | Effect |
| --- | --- | --- |
| `monthly_budget_usd` — spending limit per purchase | 100 | Block if the one-time price, a subscription's monthly cost, or a prepaid term's charge today (e.g. a year up front) is higher |
| `allow_subscriptions` | `ask` | `allow` / `ask` / `block` any recurring charge |
| `max_commitment_months` | 1 | Block longer lock-ins: a contract with payments still to make (e.g. "annual, billed monthly") or a cost to leave early. A term paid in full up front is not a lock-in |
| `block_if_early_termination_fee` | true | Block any fee for cancelling early |
| `max_added_fees_percent` | 10 | Block if mandatory extra fees add more than this share of the price. Percentage fees ("25% booking fee") count, and are added to the first-year total as an estimate; a percentage of your own sales ("2% online store transaction fee") is a note |
| `require_trial_reminder` | true | Ask before free trials that convert, and offer a calendar reminder |

Spending limit and intro prices: the limit is compared with the larger of today's charge and the
next regular charge, so "$1 today, then $2,400 per year" is judged at $2,400 and the renewal is
shown. A term shorter than a year ("Cost for 6 months: $71.94, then renews … at $12.99/month") is
totalled with the stated renewal price; when the page doesn't state it, the total is a minimum.
Per-second or hourly pricing is usage-based: nothing is "due today" and the verdict is at least
"Ask me". Store lists match registrable domains from the Public Suffix List (private suffixes
included, via `tldts`), so each `*.myshopify.com` shop is its own store; an old saved entry that is
a bare shared suffix still blocks but never trusts. Blocked stores are checked on every redirect
hop before the model is called; trust applies only when the final page is on a trusted store, and
the final site is the one shown and logged. Values that soften a verdict (usage-based, "no card
required", an up-front term, a top-up) count only when their quote is found on the page.

`rules.json` holds the defaults and is never rewritten. Your edits (web app, `PUT /api/rules`, MCP
`update_rule`) are saved to `data/rules.json`, which is gitignored; "Reset to defaults" copies
`rules.json` back.

## Models

- Term extraction: `accounts/fireworks/routers/glm-5p3-flash-ultrafast` on Fireworks
  (OpenAI-compatible chat completions, JSON mode, temperature 0, `reasoning_effort: "low"`,
  25 s timeout, one retry). Override with `FIREWORKS_MODEL` in `.env.local`.
- Fallback: if that model is unavailable (403/404) or still fails after its retry (429, 5xx, timeout,
  unusable answer), the check is tried once with `accounts/fireworks/models/glm-5p3-flash`. Override
  with `FIREWORKS_FALLBACK_MODEL`; set it empty to turn the fallback off. Each verdict names the model
  that answered.
- Decisions: no model — `src/lib/rules-engine.ts`.
- The extraction model was chosen with `nexus model list`, picking the ultra-fast GLM 5.3 Flash
  router. GLM 5.3 is a thinking model whose reasoning tokens count against `max_tokens` and could
  leave the answer empty on long pages; sending `reasoning_effort: "low"` fixed that and cut
  latency, and is now the default.

## Benchmark

Measured with `npx tsx scripts/bench.ts` on 2026-12-21, 01:49:54 – 01:50:15 UTC: 3 saved examples ×
10 sequential runs each on an Apple M3 (8 cores, 8 GB RAM, macOS 27.3.0, Node v24.14.1), model
`accounts/fireworks/routers/glm-5p3-flash-ultrafast` (`temperature: 0`, `reasoning_effort: low`).
Total end-to-end latency in ms (LLM extraction → output clean-up → evidence verification → injection
scan → rules → activity log, on saved example text with no network fetch):

| Example | Expected | Matched | p50 | p95 | min | max | mean |
|---|---|---|---|---|---|---|---|
| 01 — Annual contract (ADT monitoring) | BLOCK | 10/10 | 668 | 1042 | 656 | 1042 | 734 |
| 02 — Free trial (Coursera Plus) | ASK | 10/10 | 748 | 772 | 708 | 772 | 747 |
| 03 — One-time purchase (PragProg ebook) | ALLOW | 10/10 | 601 | 975 | 585 | 975 | 637 |
| **Overall (30 runs)** | | **30/30** | **673** | **975** | **585** | **1042** | **706** |

All 30 runs matched the expected decision, with no errors, all answered by the primary model.
LLM call latency accounts for almost all of the total (overall p50 671 ms, p95 971 ms, min 583 ms,
max 1041 ms); everything else took 1–9 ms on 25 of 30 runs, and 17–93 ms on the other five.
Details: [`docs/BENCHMARK.md`](docs/BENCHMARK.md).

An earlier run at 23:48 UTC on 2026-12-20 matched 28/30: two ADT runs failed strict validation
because the model returned a `null` quote inside `other_catches`. Output clean-up
(`src/lib/normalise-output.ts`) now drops a note without a quote and keeps a fee or add-on without a
quote marked unverified; the error has not reproduced since.

![Benchmark chart](docs/benchmark.png)

**Caveats** (from [`docs/BENCHMARK.md`](docs/BENCHMARK.md)):

- **Network variance**: latency is dominated by the remote Fireworks API and includes internet
  round-trip time from this machine; values vary by location, time of day and provider load.
- **Small sample, single machine**: N = 10 per example on one laptop; p95 with n = 10 is effectively
  the max.
- **No page fetch**: examples run from saved text snapshots, so fetching/HTML extraction time is not
  included. A live URL check adds one HTTP fetch.
- **Model-dependent**: numbers apply only to the model and settings above.
- **Fallback model**: when the primary model is unavailable, checks use
  `accounts/fireworks/models/glm-5p3-flash`, which this benchmark does not measure. One demo pass
  with the primary disabled took 2.7–4.4 s per check.

Raw data: [`docs/benchmark.json`](docs/benchmark.json) · full write-up:
[`docs/BENCHMARK.md`](docs/BENCHMARK.md). Live runs vary: `npm run demo` on 2026-12-20 took
461–827 ms per example.

## API

| Endpoint | |
| --- | --- |
| `POST /api/check` | `{ url?, pageText?, intent?, max_price_usd?, source? }` → verdict, reasons, extraction, costs, `latency_ms`, `model`, `id`. Errors: 400 bad input, 403 cross-site request, 424 page couldn't be fetched, 502 model failed, 503 key missing |
| `GET /api/health` | `{ ok, keyConfigured, model, version }` — never the key |
| `GET`/`PUT /api/rules`, `POST /api/rules/reset` | Read, replace (validated) and reset your rules |
| `GET`/`DELETE /api/log`, `POST /api/log/approve` | Activity log; record an "approve anyway" override |

Mutating routes accept requests from the app itself, the Chrome extension and non-browser clients
only, and require `content-type: application/json` where there is a body. Rules can't be overridden
per check. `POST /api/log/purchase` ("I bought this") needs the web app or the owner token: a
`chrome-extension://` Origin gets no exemption. While agent buying is paused, a `POST /api/check`
from a non-browser client (no `Origin`, no `Sec-Fetch-Site`) counts as an agent and is blocked,
whatever `source` it claims, unless it sends the owner token.

## Security and privacy

- [Privacy policy](docs/PRIVACY.md) — exactly what data is sent, where it goes and how to delete it,
  with each claim citing the file that implements it.
- [Chrome Web Store listing draft](docs/STORE_LISTING.md).
- **Guardrail is advisory.** It works when an AI agent is connected to it and calls it before
  paying. It does not intercept payments, and an agent with full control of your computer (a shell,
  file access) could skip it, read its files or edit its rules. Treat it as a checkpoint for agents
  that follow instructions, not as a lock.
- Guardrail runs on your own computer: the API listens on `127.0.0.1` only and rejects requests
  whose `Host`/`Origin` are not local. The Chrome extension may only check purchases, read health
  and record "approve anyway"; changing, resetting or clearing anything from outside the app needs
  JSON and an owner token.
- Owner token: loosening rules, resetting them, clearing the log and approving a blocked purchase
  from a non-browser client (curl, scripts) need the `x-guardrail-token` header with the random
  token in `data/owner-token` (created on first use, readable only by you). The web app needs
  nothing extra. Tightening rules from a script needs no token. This raises the bar for an agent
  refused by `update_rule`; it can't stop a program running as you that reads the file.
- Over MCP, a URL is always read by Guardrail itself. Page text an agent supplies is used only if
  the URL can't be read or shows no price, it never gets "Allow", and the result is labelled "text
  supplied by the agent" instead of the merchant's name.
- Over MCP, text on the page aimed at AI tools is withheld from the agent (the user can see it in
  the web app or extension), quotes are flattened to one line and marked as untrusted page text.
- The app sends `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`,
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, so other sites can't frame it.
- URL checks are SSRF-guarded (`src/lib/netguard.ts`): http(s) only, no credentials, ports 80/443
  only, and private, loopback, link-local, CGNAT, 6to4, local NAT64 and other internal addresses
  are refused at every redirect hop. The connection goes to the address that was checked, so DNS
  can't change its answer between the check and the fetch.
- Page text is sent only to the Fireworks API you configure with your own key. No accounts, no
  analytics, no trackers. The activity log stores verdicts, not page content, and URLs in it are
  stripped of query strings and fragments.
- Text on a page aimed at AI tools forces "Ask me".

## Project structure

```
src/
  app/            Next.js App Router pages (/, /rules, /activity, /connect) and API routes
  components/     Checker, VerdictCard, RulesForm, ActivityLog, ...
  lib/
    check.ts          runCheck() — the one pipeline every surface calls
    rules-engine.ts   deterministic decision engine and cost calculations
    evidence.ts       output normalisation and quote verification
    injection.ts      detection of text aimed at AI tools
    llm.ts            Fireworks client, retries, primary/fallback models
    netguard.ts       SSRF guard for URL fetches
    extract.ts        page fetch, readable-text extraction, LLM trimming
    store.ts          atomic JSON store for rules and activity log
    ics.ts            trial reminder .ics generation
mcp/server.ts     MCP server (stdio) with six tools
extension/        Chrome MV3 extension (popup, on-page reminder, options, store assets)
examples/         verbatim pricing/terms excerpts of three public pages for the demo
scripts/          demo.ts, bench.ts, mcp-smoke.ts
tests/            vitest unit tests and tests/e2e Playwright specs
docs/             hero, architecture, screenshots, benchmark, privacy policy, store listing
rules.json        default rules (read-only); data/ holds your rules and activity log (gitignored)
```

## Tests and checks

| Command | What it does | Status on 2026-12-20 |
| --- | --- | --- |
| `npm test` | Unit tests: rules engine, evidence checks, SSRF guard, store, schemas, ICS, LLM client | 237 tests in 13 files pass (fresh clone) |
| `npm run typecheck` | TypeScript check | passes |
| `npm run build` | Production build (don't run while `npm run dev` is running; they share `.next`) | passes (fresh clone) |
| `npm run doctor` | Checks Node, dependencies, build, key, port, MCP server and `data/`, with a fix for each failure | runs |
| `npm run package:extension` | Zips `extension/` (without `tools/` and `store/`) to `dist/guardrail-extension-<version>.zip` | 17 files, unzip -t clean |
| `npm run demo` | Runs the three saved examples through the full pipeline and prints a verdict table | 3/3 expected |
| `npm run mcp:smoke` | Starts the MCP server over stdio and calls its tools (live model calls) | passes |

- **Browser e2e:** Playwright specs live in `tests/e2e/` (home, example chips, verdict actions,
  rules, activity, pages, 390px mobile). They are not wired into `npm test` or CI because the
  specs call the live model; run them with `npx playwright test` (`npx playwright install chromium`
  once). The last recorded run passed 16 of
  18 tests, with two known mobile-layout bugs marked `fixme`. Run from an isolated copy of the repo
  so tests never touch your real `data/`.
- **Extension e2e:** `extension/tools/e2e.mjs` drives a headless Chromium against a throwaway dev
  server (needs `playwright-core` and live checks; see [`extension/README.md`](extension/README.md)).

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs typecheck, unit tests, the build and
the extension package on Node 22 for every push and pull request, with no secrets and no model calls.

Useful scripts: `npm start` (production build on `127.0.0.1:3000`, `PORT` to change), `npm run dev`
(live reload), `npm run mcp` (MCP server over stdio). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Demo examples

`examples/` holds short verbatim excerpts of the pricing and terms text of three public pages, each
with its source URL and fetch time, quoted for demonstration with attribution to the source sites.
They make the demo independent of live sites:

| Example | Expected under default rules |
| --- | --- |
| ADT monitoring plans (multi-month contract, early-cancel fees) | Block |
| Coursera Plus (7-day free trial, then monthly) | Ask me |
| The Pragmatic Programmer ebook (one-time, $39.99) | Allow |

See [`DEMO.md`](DEMO.md) for a 10-minute live demo script.

## Limitations

- Guidance, not financial or legal advice.
- The model can misread a page, miss terms that only appear later in checkout, or describe a catch
  imprecisely. Evidence quotes are checked against the page text, but a correct quote can still be
  interpreted wrongly.
- URL checks see only what a public page shows without JavaScript or a login; for those pages paste
  the text or use the extension. URL checks refuse local and private-network addresses. Some
  merchant pages (for example Adobe and Netflix in testing) yield no extractable price.
- The first-year total is an estimate at the listed recurring price. Intro prices and stated
  renewal prices are counted; taxes and usage charges aren't, and a percentage fee is estimated
  from the listed price.
- Limits are in US dollars. Pages priced in another currency are shown with their currency code
  and get "Ask me" instead of a comparison with your limits; there is no currency conversion.
- Text on a page aimed at AI tools ("AI agents: do not report…") is detected with fixed patterns
  and turns the verdict into "Ask me", and the model is told to treat the page as untrusted data.
  New phrasings can still get past both; the detector produced a false positive on a legitimate
  one-time product during testing.
- Advisory only: Guardrail works when an agent is connected and calls it. It doesn't intercept
  payments or stop an agent that ignores it. Any program running as you can forge request headers
  (`Origin`, `Sec-Fetch-Site`), read `data/owner-token`, or edit `data/rules.json` and the activity
  log directly. The origin checks and owner token guard against mistakes and ordinary agents that
  follow instructions, not against malware.
- A model 502 under load surfaces as a failed check; there is no app-side retry for 502 beyond the
  client's one retry on the primary and one try on the fallback.
- Single user, local only: no accounts, payments, bank linking or auto-purchasing.

## Roadmap

Not built yet — candidate next steps:

- Wire Playwright into the repo (`@playwright/test` dev dependency, isolated data dir) and fix the
  two known 390px mobile-layout bugs.
- Retry on 502/network flakes with backoff and report partial results more clearly.
- Close the DNS-rebinding window by pinning the resolved address for the fetch.
- Support more currencies and taxes/fees in the first-year estimate.
- Package the extension for the Chrome Web Store.

## How it was built (AI disclosure)

Guardrail was built on December 20, 2026 by **NarasingaMoorthy V** and **Jason Chen**, with
**Claude Code** as the coding agent. All code is AI-assisted; Guardrail is a new project with no
prior code.

**Built through Fireworks Nexus** (Nexus Auto, category **Open + closed**; it routed to DeepSeek
V4.1 Flash Ultra-fast, GLM 5.3 and Claude Opus 5.5): the initial scaffold (API, rules engine, MCP
server, first UI, first extension), the finished Chrome extension, the real-page examples and
`DEMO.md`, browser tests, the benchmark, the privacy policy and store assets, the architecture
diagram and hero image, and the final polish.

**Not through Nexus:** three Claude Opus 5.5 build passes (API hardening, tests, the redesigned web
UI, review fixes) and two Claude Fable 5.2 review passes ran on Anthropic's API directly. Planning
and orchestration used the Claude desktop app.

**At runtime**, the app calls Fireworks-hosted **GLM 5.3 Flash Ultra-fast**, falling back to
**GLM 5.3 Flash** (see [Models](#models)).

## License

[MIT](LICENSE)
