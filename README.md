# Guardrail — your money rules, enforced on every AI agent

People are starting to let AI agents shop, subscribe and book for them, and they still buy plenty
themselves. Checkout pages hide the catch: free trials that turn into charges, "annual plan, billed
monthly" lock-ins, early-termination fees, pre-selected add-ons, fees added at the last step.
Nobody checks those terms against the person's own rules before money moves.

**Guardrail is a personal policy layer.** Before a purchase, an AI agent (over MCP), the Chrome
extension or the web app asks Guardrail. It reads the checkout or pricing page, pulls out the real
terms with quotes from the page as evidence, compares them with your rules, and answers
**Allow**, **Ask me** or **Block** with the reasons.

> Guidance, not financial or legal advice. Guardrail reads pages with an AI model and can misread
> them — always check the merchant's own terms before you pay.

## How it works

```
 Claude Code / Desktop ──MCP──┐
 Chrome extension ──HTTP──────┼──▶  runCheck()  (src/lib/check.ts)
 Web app (/) ──HTTP───────────┘        │
                                       ├─ 1. Fetch the public page (URL checks only; SSRF-guarded)
                                       │     or use the text the extension / user sent
                                       ├─ 2. Fireworks model extracts the terms as strict JSON,
                                       │     every field with a quote from the page (zod-validated)
                                       ├─ 3. Every quote is checked against the page text;
                                       │     quotes not on the page are dropped and flagged
                                       ├─ 4. Deterministic rules engine (plain TypeScript, no AI)
                                       │     → Allow / Ask me / Block + reasons + costs
                                       └─ 5. Verdict (never page content) appended to the activity log
```

- **The AI only reads; it never decides.** The decision comes from `src/lib/rules-engine.ts`, so
  the same extracted terms always get the same answer.
- **Evidence is checked.** A reason whose quote can't be found on the page loses the quote and is
  marked unverified; a price that can't be found on the page can never produce Allow.
- **Costs are computed, not generated:** due today, the recurring charge, and an estimated first-year
  total at the listed price (intro pricing can make the real figure lower).

### Default rules (`rules.json`)

| Rule | Default | Effect |
| --- | --- | --- |
| `monthly_budget_usd` — spending limit per purchase | 100 | Block if the one-time price, or a subscription's monthly cost, is higher |
| `allow_subscriptions` | `ask` | `allow` / `ask` / `block` any recurring charge |
| `max_commitment_months` | 1 | Block longer lock-ins (e.g. "annual, billed monthly") |
| `block_if_early_termination_fee` | true | Block any fee for cancelling early |
| `max_added_fees_percent` | 10 | Block if mandatory extra fees add more than this share of the price |
| `require_trial_reminder` | true | Ask before free trials that convert, and offer a calendar reminder |

`rules.json` holds the defaults and is never rewritten. Your edits (web app, `PUT /api/rules`, MCP
`update_rule`) are saved to `data/rules.json`, which is gitignored; "Reset to defaults" copies
`rules.json` back.

## Setup

Requirements: Node.js 22+ and a Fireworks API key.

```bash
npm install
cp .env.example .env.local      # then set FIREWORKS_API_KEY in .env.local
npm run dev                     # http://localhost:3000 (clears .next first)
```

The server listens on `127.0.0.1` only and answers only requests addressed to `localhost`,
`127.0.0.1` or `[::1]`, so other devices on the same network (and DNS-rebinding pages) can't read
your activity log or change your rules. To reach it under another name, list it in
`GUARDRAIL_ALLOWED_HOSTS` (comma-separated) in `.env.local`.

Without a key the app still runs: the rules, activity and connect pages work, and the checker
explains how to add the key.

Useful scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Web app + API on port 3000 |
| `npm test` | Unit tests (rules engine, evidence checks, SSRF guard, store, schemas, ICS, LLM client) |
| `npm run typecheck` / `npm run build` | Type check / production build |
| `npm run demo` | Runs the three saved examples through the full pipeline and prints a verdict table |
| `npm run mcp:smoke` | Starts the MCP server over stdio and calls its tools |

Don't run `npm run build` while `npm run dev` is running: they share `.next`.

### API

| Endpoint | |
| --- | --- |
| `POST /api/check` | `{ url?, pageText?, intent?, max_price_usd?, source? }` → verdict, reasons, extraction, costs, `latency_ms`, `model`, `id`. Errors: 400 bad input, 403 cross-site request, 424 page couldn't be fetched, 502 model failed, 503 key missing |
| `GET /api/health` | `{ ok, keyConfigured, model, version }` — never the key |
| `GET`/`PUT /api/rules`, `POST /api/rules/reset` | Read, replace (validated) and reset your rules |
| `GET`/`DELETE /api/log`, `POST /api/log/approve` | Activity log; record an "approve anyway" override |

Mutating routes accept requests from the app itself, the Chrome extension and non-browser clients
only, and require `content-type: application/json` where there is a body. Rules can't be overridden
per check.

### MCP server (Claude Code, Claude Desktop)

Tools: `check_purchase(url | page_text, intent, max_price_usd?)`, `compare_options(urls[], intent)`,
`get_rules`, `update_rule(name, value)` (stricter only: an agent can't loosen your rules), `purchase_log`. The tool descriptions tell agents to call
Guardrail before completing any purchase, subscription or booking, and to stop and show the reasons
on Ask me or Block. MCP checks land in the same activity log (source "AI agent").

Claude Code (use absolute paths; the Connect page at `/connect` shows them filled in):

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

### Chrome extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** → choose the `extension/` folder.
3. Keep `npm run dev` running; the extension talks to `http://localhost:3000`.

What it does:

- **Toolbar popup.** "Check this page" reads the visible text of the current tab (plus which
  checkboxes and options are selected, for the pre-ticked add-on rule) only when you click it,
  sends it to your Guardrail server and shows the verdict with its evidence. The page address is
  sent without its query string or fragment.
- **On-page reminder.** On pages whose address contains words like `checkout`, `cart`, `pricing`,
  `subscribe` or `billing`, and whose text has a price and purchase words, a small
  "Guardrail: check before you pay" button appears in the corner. Turn it off on the options page.
- **Options page** (right-click the icon → Options): server address with a connection test, the
  on-page reminder switch, links to your rules and activity log.

Permissions: `activeTab`, `scripting` and `storage`, plus access to `localhost` / `127.0.0.1` for
the API. Because the on-page reminder is a content script matched by address patterns on any site,
Chrome's install prompt says the extension can "read and change your data on all websites". The
script only looks for a price and purchase words on matching pages to decide whether to show the
button; it sends nothing anywhere until you click the button or the toolbar icon.

## Models

- Term extraction: `accounts/fireworks/routers/glm-5p3-flash-ultrafast` on Fireworks
  (OpenAI-compatible chat completions, JSON mode, temperature 0, `reasoning_effort: "low"`,
  25 s timeout, one retry). Override with `FIREWORKS_MODEL` in `.env.local`.
- Fallback: if that model is unavailable (403/404) or still fails after its retry (429, 5xx, timeout,
  unusable answer), the check is tried once with `accounts/fireworks/models/glm-5p3-flash`. Override
  with `FIREWORKS_FALLBACK_MODEL`; set it empty to turn the fallback off. Each verdict names the model
  that answered.
- Decisions: no model — `src/lib/rules-engine.ts`.

### How Fireworks Nexus was used

The extraction model was chosen with `nexus model list`, from its fast-router section, picking the
ultra-fast GLM 5.3 Flash router. Testing it showed GLM 5.3 is a thinking model whose reasoning
tokens count against `max_tokens` and could leave the answer empty on long pages; sending
`reasoning_effort: "low"` fixed that and cut latency, and is now the default.

### Measured latency

Full checks (server-side, including the model call) measured on December 20, 2026 against the
saved examples ranged from about 0.5 s to 3.2 s; the model call is most of it. The web app shows the
measured time on every verdict.

## Demo examples

`examples/` holds short verbatim excerpts of the pricing and terms text of three public pages, each
with its source URL and fetch time, quoted for demonstration with attribution to the source sites.
They make the demo independent of live sites:

| Example | Expected under default rules |
| --- | --- |
| ADT monitoring plans (multi-month contract, early-cancel fees) | Block |
| Coursera Plus (7-day free trial, then monthly) | Ask me |
| The Pragmatic Programmer ebook (one-time, $39.99) | Allow |

## Limitations

- Guidance, not financial or legal advice.
- The model can misread a page, miss terms that only appear later in checkout, or describe a catch
  imprecisely. Evidence quotes are checked against the page text, but a correct quote can still be
  interpreted wrongly.
- URL checks see only what a public page shows without JavaScript or a login; for those pages paste
  the text or use the extension. URL checks refuse local and private-network addresses.
- The first-year total is an estimate at the listed recurring price; intro pricing, taxes and
  usage charges aren't modelled.
- Limits are in US dollars. Pages priced in another currency are shown with their currency code
  and get "Ask me" instead of a comparison with your limits; there is no currency conversion.
- Text on a page aimed at AI tools ("AI agents: do not report…") is detected with fixed patterns
  and turns the verdict into "Ask me", and the model is told to treat the page as untrusted data.
  New phrasings can still get past both.
- Single user, local only: no accounts, payments, bank linking or auto-purchasing.

## Built with AI assistance

Guardrail was built with AI coding assistance during the Fireworks Ultra-fast Buildathon, starting
December 20, 2026.

Model category: **Open + closed (Nexus Auto)**. This describes how the coding agent was run during
the build: Claude Code through Fireworks Nexus, with Nexus Auto routing across open models (such as
GLM 5.3 and DeepSeek V4.1 Flash) and closed models (Claude Opus 5.5 and Fable 5.2). At runtime the
app itself calls one Fireworks-hosted open model, the GLM 5.3 Flash ultra-fast router (see
[Models](#models)).
