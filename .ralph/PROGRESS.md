# Guardrail build progress

## 2026-12-20 15:10 PST — iteration 1: core API, MCP, tests

Done (all verified):
- A1 `GET /api/health` → `{ ok, keyConfigured, model, version }`; reports whether the key is set, never the key.
- A2 `/api/check` hardening: browser UA, redirects, 10 s timeout, 2 MB streamed cap, http(s) only. Typed `GuardrailError` → 400 bad input, 424 page could not be fetched (friendly "paste the page text instead" messages), 502 LLM failed, 503 key missing/rejected. When both `url` and `pageText` are sent, the text wins (it's what the user sees; the extension sends both), so a fetch failure never blocks a check that has text.
- A3 LLM: model from `nexus model list` FAST ROUTERS → `accounts/fireworks/routers/glm-5p3-flash-ultrafast` (short ids are expanded). GLM 5.3 is thinking-only and was burning `max_tokens` on reasoning, returning empty content on longer pages; fixed with `reasoning_effort: "low"` (337 → ~13 reasoning tokens, ~0.5–1 s) and max_tokens 4000. 25 s timeout, 1 retry on timeout/429/5xx/bad JSON/schema failure, strict zod, explicit JSON shape in the prompt. `trimForLlm` keeps page opening + pricing-dense sentences (24k chars). Result carries `model`, `latency_ms`, `llm_latency_ms`, `costs` (due today / recurring / est. first-year total), `id`.
- A4 `GET/PUT /api/rules` (strict zod), `POST /api/rules/reset`, `GET/DELETE /api/log`, `POST /api/log/approve` (override entry linked to the check; idempotent; refuses ALLOW). Log stores no page content. Atomic writes + in-process write queue. State lives in `GUARDRAIL_HOME` (defaults to cwd; MCP server sets it to the repo).
- A5 vitest: 70 tests (rules engine edge cases, costs, schemas, ICS, extraction/trim, store, LLM retry with mocked fetch).
- A6 `npm run typecheck`, `npm test`, `npm run build` all pass.
- C1–C3 MCP: `check_purchase(url|page_text, intent, max_price_usd?)`, `compare_options(urls[], intent)`, `get_rules`, `update_rule` (enum names, refuses to be used to bypass a BLOCK), `purchase_log`. Logs with source "mcp" to the shared log (seen via `/api/log`). `npm run mcp:smoke` spawns the server from `~` and passes, including live `check_purchase` and `compare_options`.
- E2 `npm run demo` prints a table; live run 3/3 expected (BLOCK 1046 ms, ASK 699 ms, ALLOW 504 ms).
- Engine fix: a page with no price found is now ASK ("couldn't find a price"), not ALLOW.

Verification: curl of every endpoint and error path on `next dev :3000`; approve flow (BLOCK → override logged, source extension); live URL check of pragprog.com (ALLOW, 1.1 s). Dev server stopped.

Notes / decisions:
- `FIREWORKS_API_KEY` was present in `.env.local` (non-empty; never printed).
- `src/lib/ics.ts` (trial reminder .ics, RFC 5545 folding/escaping) is ready for B3/D1.
- The activity log has a few entries from this iteration's verification (local, gitignored). A cleanup via `curl -X DELETE` was refused by the permission checker, so they were left in place.
- Next.js warns about the parent folder's package-lock.json (outside this repo); harmless.

Next: B1–B7 (design system, hero checker, verdict card using `costs`/`ics`, rules/activity/connect pages), then D (extension: send `source: "extension"` and use `/api/log/approve`), then E1/E3.

### F0 status (15:15 PST)
- Live via HTTP API (`POST /api/check`, pageText from examples/): Adobe BLOCK (server 846 ms, LLM 842 ms), Audible ASK (664 / 663 ms), PragProg ALLOW (516 / 515 ms). All expected.
- Live `npm run demo`: 3/3. Live MCP `check_purchase` (586 ms) and `compare_options` (recommends the passing option): pass.
- Still open in F0: web UI and extension end to end. They depend on B2/B3 and D1, which are next.
