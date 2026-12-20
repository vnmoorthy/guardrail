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

## 2026-12-20 15:12 PST — Review 1

**Not demo-ready.** The core (API, rules engine, MCP) works; the product around it is mostly unbuilt and there is one real security hole.

What was run:
- `npm run typecheck` pass. `npm test` pass (70 tests). `npm run build` pass. `npm run mcp:smoke` pass (5 tools, live `check_purchase` 2.7 s, `compare_options` recommends the passing option). `npm run demo` 3/3 (1.5–1.7 s each).
- Dev server on :3000 (state pointed at a scratch folder, so the real `rules.json` and activity log were not touched; `mcp:smoke` added its usual entries to the local gitignored log). Pages: `/` 200; `/rules`, `/activity`, `/connect`, `/favicon.ico`, `/opengraph-image` 404. API: health, rules GET/PUT/reset, log GET, approve (refuses ALLOW, idempotent on BLOCK), and check error paths (no body, bad JSON, empty, `file://`, bad URL, unreachable host, GET → 405) all behave as documented.
- Live checks of the three examples over HTTP, twice each: BLOCK / ASK / ALLOW as expected every time, 1.0–3.2 s.
- Not exercised: the Chrome extension in a browser (code read only), DELETE `/api/log`.

Checked items: every `[x]` (A1–A6, C1–C3, E2) was re-verified and stays checked. A2 does what its line says, but see F1.

Top risks, in order:
1. **SSRF (F1)** — the URL fetch reaches localhost and private addresses; verified by reading a page served on 127.0.0.1. Any website in the user's browser can also trigger it (F10).
2. **No README, no DEMO.md, one page of UI (F2, B1–B7, D1–D4, E1, E3)** — 1 h 30 min to the 4:45 PM freeze. The hackathon disclosures (AI assistance, models, Nexus usage, limitations) currently exist only in the page footer.
3. **Evidence and accuracy claims (F3, F4, F5, F8)** — quotes are called verbatim but never verified; the Adobe example sometimes says "you cannot cancel online", which the page does not say; "$X/month billed annually" can be under-counted 12×; one example header carries an unverified claim about Adobe.
4. **Rules can be bypassed or drift (F6, F7)** — the check API accepts caller-supplied rules; `rules.json` is tracked and rewritten at runtime.
5. **Live-demo stability (F9, F15)** — one Turbopack panic killed the dev server after a build (recovered on restart); latency today is 1–3 s, not the 0.5–1 s recorded earlier, so avoid fixed speed claims.

No key leakage found: `.env.local` and `data/` are ignored and absent from history, the health route reports only `keyConfigured`, and error paths don't echo the key or upstream bodies.

Suggested order for the builder: F1 → F6 → B2/B3 (with F17) → F4/F5/F3 → B4–B7 → D1/D2 (with F12) → F2/E3/E1/F8 → the rest.
