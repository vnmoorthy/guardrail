# Guardrail — build checklist (single source of truth for the build loop)

Mark items `[x]` only when verified by actually running them. Mark `[!]` with a one-line reason if blocked.
Anything that needs a live LLM call is blocked until `FIREWORKS_API_KEY` is non-empty in `.env.local` (check the length only; never print it).

## A. Core + API
- [x] A1. `GET /api/health` returns `{ ok, keyConfigured: boolean, model, version }` (never the key).
- [x] A2. `POST /api/check` robust: URL fetch with browser-like User-Agent, redirects, 10s timeout, 2 MB limit; falls back to `pageText`; clear JSON errors (400 bad input, 424 page could not be fetched, 503 key missing) that the UI shows nicely.
- [x] A3. LLM step: fast Fireworks model (pick current IDs with `nexus model list`; prefer an ultrafast variant), 25s timeout, 1 retry, chunk/trim long pages sensibly, strict zod validation; `latency_ms` and `model` in the result.
- [x] A4. `GET/PUT /api/rules` (validated) and `POST /api/rules/reset`; `GET /api/log` and `DELETE /api/log`; `POST /api/log/approve` records a user override.
- [x] A5. Unit tests with vitest: rules engine (ALLOW/ASK/BLOCK edge cases), schema validation, ics generation. `npm test` passes.
- [x] A6. `npm run typecheck` (tsc --noEmit) and `npm run build` pass with zero errors.

## B. Web app UI/UX (must look like a funded consumer product)
- [ ] B1. Design system: clean, premium, trustworthy (think Linear/Stripe quality). Tailwind, a distinctive but restrained palette, great typography, light + dark mode, smooth micro-interactions, fully responsive down to 375px, accessible (labels, focus rings, contrast, keyboard).
- [ ] B2. Home (`/`): hero that explains Guardrail in 5 seconds ("Your money rules, enforced on every AI agent"), live checker right in the hero: tabs for URL / paste text, optional intent field, three one-click example chips (from `examples/`), Check button with loading state and a live latency timer.
- [ ] B3. Verdict card: big ALLOW / ASK ME / BLOCK state, cost breakdown (due today, recurring, first-year total), each catch as a row with severity + verbatim evidence quote, rule that fired, model + latency. Buttons that all work: Copy summary, Download trial reminder (.ics), Approve anyway (logs override), Check another.
- [ ] B4. Rules page (`/rules`): edit every rule with proper inputs (budget, subscriptions allow/ask/block, max commitment months, block early-termination fee, max added fees %, require trial reminder), validation, Save (toast), Reset to defaults.
- [ ] B5. Activity page (`/activity`): log of checks/approvals (time, site, intent, decision, latency, source = web/extension/mcp), filter by decision, empty state, Clear log with confirm.
- [ ] B6. Connect page (`/connect`): copy-able setup for Claude Code (`claude mcp add ...` with the absolute path), Claude Desktop JSON, Chrome extension load-unpacked steps; live status of key/model from `/api/health`.
- [ ] B7. Global nav + footer, 404 page, error boundary, favicon/OG image, page titles. No dead links or buttons anywhere.

## C. MCP server
- [x] C1. Tools: `check_purchase(url|page_text, intent, max_price_usd?)`, `compare_options(urls[], intent)` (checks each and recommends the best option that passes the rules), `get_rules`, `update_rule`, `purchase_log`. Clear tool descriptions telling agents to call before any purchase and to stop on ASK/BLOCK.
- [x] C2. Logs every check with source = "mcp" into the shared activity log so it shows up in the web app.
- [x] C3. `npm run mcp:smoke` spawns the server via the SDK client, lists tools and calls `get_rules` + `purchase_log` (and `check_purchase` when the key is set). Passes.

## D. Chrome extension (MV3)
- [ ] D1. Popup matches the web app design; "Check this page" reads visible text + checked checkboxes/selected options of the active tab (scripting API), sends to the API, shows the same verdict card with working Copy / .ics / Approve buttons, loading and error states.
- [ ] D2. Options page: API base URL (default http://localhost:3000), test-connection button using `/api/health`.
- [ ] D3. Content script badge: on pages that look like checkout/pricing/subscribe pages, show a small unobtrusive "Guardrail: check before you pay" pill that opens the check. Can be disabled in options.
- [ ] D4. Manifest permissions minimal; icons 16/48/128; loads unpacked with zero errors.

## E. Demo + honesty
- [ ] E1. Examples must be REAL: re-fetch each source URL now and save the extracted visible text with source URL + fetch timestamp. If a page can't be fetched, replace it with another real public page that can (one annual-commitment plan page, one free-trial-that-converts page, one one-time purchase under budget). Never invent page content; remove unverified claims from comments.
- [x] E2. `npm run demo` prints a neat table (example, decision, top reason, latency) for all three. Passes with the key set.
- [ ] E3. `DEMO.md`: a 10-minute live demo script (web app → rules → MCP in Claude Code "buy me the cheapest Photoshop plan" → extension on a real page → activity log), with exact commands and expected results.

## F. Review findings (added by the reviewer; fix these too)
- [ ] F0. (Added 3:10 PM) FIREWORKS_API_KEY is now configured and verified. Re-open and complete every item marked [!] needs key: live checks on all 3 examples via the API and the web UI, npm run demo, MCP check_purchase and compare_options, extension end to end. Measure real latency.
