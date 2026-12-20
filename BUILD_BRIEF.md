# Build brief: Guardrail — your money rules, enforced on any AI agent

Hackathon: Fireworks Ultra-fast Buildathon, Startup track, model category "Open + closed" (Nexus Auto).
Deadline: Sun Dec 20, 8:59 PM PST. **Feature freeze: 4:45 PM PST.** Core API + MCP working by 4:00 PM, extension by 4:45 PM.
This is a NEW project started today. Build only inside this `guardrail/` folder; ignore the files in the parent folder.

## User and problem
People are starting to let AI agents (Claude, ChatGPT, browser agents) shop, subscribe and book for them, and they also buy things themselves. Checkout pages hide the catch: free trials that convert to paid, annual plans billed monthly with early-termination fees, pre-ticked add-ons, fees added at the last step, phone-only cancellation. Nobody checks these against the person's own rules before money moves.

Guardrail is a personal policy layer: before any purchase, an agent (via MCP) or the person (via the Chrome extension) asks Guardrail. It reads the checkout/pricing page, extracts the real terms with quoted evidence, compares them to the user's rules, and answers **ALLOW / ASK ME / BLOCK** with reasons.

## Components (one repo, shared core)
1. **Core + API** — Next.js (App Router, TypeScript) + Tailwind.
   - `POST /api/check` with `{ url?, pageText?, intent?, rules? }`. If only `url` is given, fetch the public page server-side and extract readable text (cheerio or similar; strip scripts/nav).
   - LLM step (Fireworks, OpenAI-compatible API `https://api.fireworks.ai/inference/v1/chat/completions`, key from env `FIREWORKS_API_KEY` in `.env.local`, gitignored). Use a fast Fireworks model; pick a current ID with `nexus model list` (prefer an "ultrafast" variant if available). Strict JSON validated with zod:
     `price_today, recurring_price, billing_period, trial_converts_on_or_after, commitment_months, early_termination_fee, cancel_method, auto_renew, pre_ticked_addons[], added_fees[], other_catches[]` — every non-null field includes a short **verbatim quote** from the page as evidence.
   - Deterministic rules engine (plain TypeScript, not the LLM) compares the extraction with the rules and returns `decision`, `reasons[]` (each pointing to its evidence quote), and `latency_ms`.
   - Default rules in `rules.json`: `monthly_budget_usd: 100`, `allow_subscriptions: "ask"`, `max_commitment_months: 1`, `block_if_early_termination_fee: true`, `max_added_fees_percent: 10`, `require_trial_reminder: true`.
   - Simple web page at `/` to paste a URL or text and see the verdict card (good for the demo and judges).
2. **MCP server** — TypeScript, `@modelcontextprotocol/sdk`, stdio, in `mcp/`. Tools: `check_purchase(url, intent, max_price_usd?)`, `get_rules()`, `update_rule(name, value)`, `purchase_log()`. It calls the core (shared module or the local API). README must show how to add it to Claude Code (`claude mcp add ...`) and Claude Desktop.
   - Tool description must tell agents: "Call this before completing any purchase, subscription or booking. If the decision is ASK or BLOCK, stop and show the user the reasons."
3. **Chrome extension** — Manifest V3, in `extension/`. Button in the popup ("Check this page") sends visible text plus checked checkboxes to the API and shows the verdict card with evidence. Optional: "Remind me before the trial ends" downloads an `.ics` file. Load unpacked; no Web Store publishing.

## Demo inputs (save snapshots so the demo never depends on a live site)
- Adobe Creative Cloud plans page (public): annual plan billed monthly with an early-termination fee → expected BLOCK under default rules.
- One public "free trial" signup/pricing page that converts to paid → expected ASK with a trial reminder.
- One simple one-time purchase under budget → expected ALLOW.
Save each page's extracted text in `examples/` and add an `npm run demo` script that runs all three and prints the verdicts and latency.

## Done means
- `npm run dev` works; `/api/check` returns correct verdicts for the 3 examples; `npm run demo` passes.
- MCP server works from Claude Code: asking "buy me the cheapest Photoshop plan" leads the agent to call `check_purchase` and stop on BLOCK.
- Extension loads unpacked and shows the verdict on a real page.
- README: problem and user, how it works (diagram optional), setup for API/MCP/extension, models used, **how Fireworks Nexus was used to build it**, limitations ("guidance, not financial or legal advice"; can misread pages), disclosure that it was built with AI coding assistance during the buildathon starting Dec 20, 2026.
- Git repo initialised in `guardrail/`. Ask the user before creating the GitHub repo or making it public, and before any deploy.

## Rules for you (the coding agent)
- Never print, log or commit API keys. If `FIREWORKS_API_KEY` is missing, stop and ask the user to add it to `.env.local`.
- Don't store users' page content beyond the request.
- Get one end-to-end path working first (API + 1 example), then MCP, then extension, then polish.
- Out of scope: accounts, payments, bank linking, auto-purchasing, Web Store publishing.
