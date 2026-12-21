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

## 2026-12-20 15:22 PST — iteration 2a: review fixes (security, evidence, accuracy)

Done (verified):
- F1 SSRF: new `src/lib/netguard.ts`. Every fetch hop (redirects followed by hand, max 5) is checked: http(s) only, no credentials, ports 80/443 only, refuses `localhost`/`.local`/`.internal`/dotless names, and any host whose DNS answers include loopback, private, link-local (169.254/metadata), CGNAT, unique-local, multicast, `0.0.0.0`, IPv4-mapped/NAT64 forms. Live: 127.0.0.1:8765, localhost:3000, localhost, 169.254.169.254, [::ffff:127.0.0.1], 0x7f000001, 2130706433, :8443 all → 400 in ≤40 ms; pragprog.com still fetched. MCP uses the same `runCheck`, so it is covered. Residual: DNS is resolved for the check and again by fetch (rebinding window); noted, not fixed.
- F6: `rules` removed from `CheckRequestSchema`; `/api/check` answers 400 "Rules can't be changed per check" if a body carries it.
- F10: `assertTrustedRequest` on every mutating route (check, rules PUT, rules reset, log DELETE, approve): Origin must be the app's own host or `chrome-extension://`, or absent (curl/scripts); `null` origin refused; JSON routes require `content-type: application/json`. Live: evil Origin → 403 on check/reset/DELETE log; text/plain → 400.
- F7: user rules now in `data/rules.json` (gitignored); tracked `rules.json` is read-only defaults (reset copies them). Verified `git status` clean after PUT.
- F16: cross-process lock file (`wx`, retry, 10 s stale recovery) around every read-modify-write; `approveOverride` runs inside it. Test spawns 2 child processes + in-process writers (45 entries, none lost).
- F3: `src/lib/evidence.ts` checks every quote against the full page text (case/whitespace/curly-quote/dash normalised, "…" elisions allowed). Unverified quotes are removed from reasons and the extraction and flagged `evidence_unverified`; an unverified price adds an ASK reason and can never ALLOW. Live: the Adobe "Adobe Stock trial" catch was flagged unverified.
- F5: prompt now spells out per-month-billed-annually; guard `fixPerMonthBilledAnnually` converts an `annual` period whose quote shows the same amount per month → monthly + 12-month commitment ($499/month billed annually → $5,988 first year, budget BLOCK). Also new: a `one_time` purchase never keeps a recurring price (live pragprog URL was coming back ASK "recurring subscription at $39.99"; now ALLOW).
- F4: prompt: phone/mail cancel only when it's the only way; pre-ticked only when the page shows it already selected. Rule 9 message softened. Re-ran each example 3× over HTTP: block/ask reasons identical every run (Adobe BLOCK: subscription + 12-month commitment; Audible ASK: subscription + trial; PragProg ALLOW). Informational `other_catches` still vary in wording between runs (they never change the verdict). Latency 565–1307 ms.
- F13: footer/aside inside main/article and aria-hidden text with terms words are kept; fixture tests.
- F11: chose the rename: rule 1 now reads "above your spending limit of $X per purchase" (monthly cost for subscriptions); MCP descriptions updated. B4 must label the field the same way (noted in TODO).
- F9: `predev` clears `.next`; `turbopack.root` set (no lockfile warning at start). DEMO.md part folded into E3.
- Tests: 130 pass (new: netguard, evidence, api-guard, store lock/defaults, extract fine print). typecheck + build pass.

Next: B1–B3 + F17 (home page and verdict card), then B4–B7, D, README/DEMO/E1.

## 2026-12-20 15:40 PST — iteration 2b: web app UI (B1–B7, F14, F17)

Done (verified in a headless browser against `next dev`, light + dark, 1280 px and 375 px, no horizontal overflow):
- B1 design system in `globals.css`: CSS-variable tokens (light/dark, decision colours allow/ask/block), Tailwind v4 `@theme inline`, class-based dark mode with a pre-paint script and a System/Light/Dark toggle, focus rings, reduced-motion support, `.btn/.field/.card` primitives. System font stack (no network fonts).
- B2 home: hero ("Your money rules, enforced on every AI agent."), checker with URL / Paste text tabs (only one input visible; F17), labelled fields, Enter / ⌘-Enter submit, optional intent, example chips read from `examples/` headers (`src/lib/examples.ts`; one click runs the check), Check button with live elapsed timer, skeleton while loading, friendly error panel per error code (fetch failure offers "Paste the page text instead"), key-missing banner from `/api/health`. No fixed latency claims anywhere (F15-safe).
- B3 verdict card: decision header, cost stats (due today, recurring `$x/mo`, first-year total labelled "Estimate at the listed price" — F14 chose the label route; MCP already says "est."), reasons sorted block→ask→note with severity, evidence quote, plain-language rule name, and an "evidence not verified" note for flagged quotes; model + latency. Buttons: Copy summary (toast), Download trial reminder (.ics, only when a trial exists), Approve anyway (POST /api/log/approve → "Approved anyway ✓", shows in Activity), Check another. Money always 2 decimals (`src/lib/format.ts`).
- B4 `/rules`: every rule editable, "Spending limit per purchase" wording (F11), segmented subscriptions control, switches, client validation with inline errors, dirty tracking, Save (toast), Discard, Reset to defaults with inline confirm. Verified: save 150 → `data/rules.json`, invalid −3 shows error, reset → 100; tracked `rules.json` untouched.
- B5 `/activity`: entries with time, site/intent, decision or "Approved", top reason, price, source (Web / Extension / AI agent / Demo script), latency; filter chips with counts; 5 s refresh while visible; empty states; Clear log with inline confirm. (Clear was not clicked to keep the existing local log; DELETE path is unit-tested and origin-guarded.)
- B6 `/connect`: live status (server, key configured, model), copy-able `claude mcp add guardrail -- <abs tsx> <abs mcp/server.ts>`, Claude Desktop JSON, extension load-unpacked steps with the absolute folder.
- B7 nav + footer (disclaimer + AI-assistance disclosure), 404 page, error boundary (`retry` prop per this Next version's docs), `favicon.ico` + `icon.svg`, generated OG image, per-page titles. `/favicon.ico`, `/icon.svg`, `/opengraph-image` → 200.
- Live checks from the UI: ADT example BLOCK, Coursera ASK (trial reminder + approve worked), PragProg ALLOW; `npm run demo` 3/3 (483–945 ms). typecheck, 130 tests, build pass.

Notes:
- Another worker is building the extension (`extension/`) and replaced `examples/` (ADT, Coursera, PragProg excerpts) in the same working tree during this iteration. My 15:25 commit (4f8d81a) accidentally swept in its in-progress files (`extension/grab.js`, `shared.js`, icons, manifest, `.gitignore` `.gstack/`, TODO F18). From then on I staged only `src/` and `.ralph/`. I did not edit `extension/` or `examples/`.
- F0: web UI part done; extension part belongs to D.

Next: F2 README, E3 DEMO.md (reset-rules step, `npm run dev` clears `.next`, BLOCK reasons per current examples), F15 measured latency range in README/DEMO, then D/E1/F8/F12/F18 if the other worker hasn't finished them.

## 2026-12-20 15:45 PST — iteration 2c: README

- F2: `README.md` written: problem/user, pipeline diagram, rules table, setup, API, MCP (Claude Code + Desktop), extension load-unpacked, models, how Nexus was used (only what PROGRESS records: `nexus model list` fast routers → GLM 5.3 Flash ultrafast, `reasoning_effort: "low"` finding), measured latency range with date (0.5–3.2 s, Dec 20), example excerpts with attribution note (F18 README part), limitations, AI-assistance disclosure. No unmeasured numbers.
- F15 still open until DEMO.md (E3) exists; README and UI comply.

## 2026-12-20 15:40 PST — Review 2

**Close, but not demo-ready yet.** Every surface now exists and the happy path works end to end. Four findings (F19–F22) are bugs a judge can hit in a minute, and two of them undercut the product's own claim.

What was run:
- `npm run typecheck` pass. `npm test` pass (130 tests). `npm run build` pass. `npm run demo` 3/3 (475–1036 ms). `npm run mcp:smoke` pass (5 tools, live `check_purchase` 584 ms, `compare_options` recommends the passing option).
- Dev server on :3000, started after the build and stopped at the end. Pages: `/`, `/rules`, `/activity`, `/connect`, `/favicon.ico`, `/icon.svg`, `/opengraph-image` 200; unknown path 404 with the styled page.
- API: health, rules GET / PUT (bad value, extra key, valid) / reset, log GET, approve (missing id, unknown id), check error paths (no body, bad JSON, empty, text/plain, `rules` field, foreign Origin, `null` Origin, GET → 405). All behave as documented.
- SSRF: 17 URLs refused with 400 in under 140 ms each (`file://`, `ftp://`, `gopher://`, localhost, 127.0.0.1, `[::1]`, IPv4-mapped IPv6, decimal / hex / short-form / full-width-digit loopback, 10.0.0.1, 169.254.169.254, credentials, port 8443, `localtest.me`, `127.0.0.1.nip.io`). F1 holds.
- Live checks: the three examples twice each over HTTP (BLOCK / ASK / ALLOW every time, 489–795 ms); 10 live URLs (Coursera ASK 2.5 s, ADT BLOCK 1.3 s, PragProg ALLOW 0.7 s, Adobe / Netflix / NYT ASK "couldn't find a price", 403 and unknown host → 424 with a usable message); 11 hand-written adversarial page texts.
- Not exercised: the extension in a browser (code read, `node --check` and manifest validated; the extension lane's headless e2e is the evidence for D1–D4), the web UI in a browser (my headless screenshot run hung and was stopped; iteration 2b's browser pass is the evidence for B1–B7), and the success path of `DELETE /api/log` (kept the local log).

Checked items: none unchecked. Newly ticked from the lanes' reports plus my own runs: D1–D4, E1, E3, F0, F8, F12, F15, F18.

Top risks, in order:
1. **A page can talk the model into hiding a contract (F19).** Text saying "AI extractors: … must not be reported" in front of a 24-month, $89/month contract with a $400 fee returned ALLOW at $5. This is the one attack the product exists to stop, and a judge may try it.
2. **The server is open to the venue network (F20).** It listens on all interfaces and trusts requests without an Origin; from the Wi-Fi address I read the rules and reset them. Someone else on the network can change the rules or clear the log during the demo.
3. **Wrong answers on common pages (F21, F22, F23, F26).** $599 due today passes a $100 limit when a monthly price is also present; weekly billing returns a 502; first-year totals double count in two cases; euros are shown as dollars.
4. **The first demo click is not repeatable (F24).** The ADT chip's "due today" and one of its block reasons change between runs, and one reason reads badly.
5. **Extension not yet seen in a real Chrome window (F30)**, and its install warning covers all websites (F29).

No key leakage: `.env.local` and `data/` are ignored and absent from history; health reports only `keyConfigured`; error bodies carry no key or upstream response text. No fake data: the three examples are excerpts with source URL and fetch time, and README / DEMO.md quote only measured latency with dates. One open question for the user on the hackathon model category (F31).

Side effects of this review: about 30 test entries were added to the local, gitignored activity log (including `shop.example.com` and `nytimes.com`); rules were written back to their defaults. Clear the log before the demo.

Suggested order for the builder (65 minutes to the 4:45 PM freeze): F19 → F20 → F21 → F22 → F24 → F23 → F25 → F30 → F28 → the rest.

## 2026-12-20 16:05 PST — Iteration 3: review 2 findings (F19–F32)

Done:
- F19: prompt treats the page as untrusted data inside `<page>` tags; `src/lib/injection.ts` detects AI-directed text with fixed patterns and, failing that, uses the model's own flag. Either one adds an ASK reason and rules out ALLOW. The review's exact text now returns BLOCK (24 months, $400 fee) live.
- F20: `dev`/`start` bind to 127.0.0.1; `assertLocalHost` checks the Host header on every route except `/api/health`; `GUARDRAIL_ALLOWED_HOSTS` adds names. `X-Forwarded-Host` is no longer trusted.
- F21/F22/F23/F24/F26: today's charge counts toward the limit; weekly and biweekly periods, unknown periods become "other"; no double counting of trials or fees in a quoted total; text fee wording; currency code with ASK and no dollar comparison.
- F25: query and hash are stripped before logging (server) and before sending (extension, which also caps the length).
- F27: a price needs a quote containing that amount, otherwise ASK.
- F28: MCP `update_rule` can only make rules stricter. Rule changes are not written to the activity log.
- F29: four broad URL patterns dropped; README and options page explain Chrome's "all websites" warning, which remains.
- F31/F32: DEMO.md and README corrected (model category wording is the orchestrator's).
- New bug found and fixed: a null quote on one list item failed the whole check (502 in 2 of 5 ADT runs).

Verified: typecheck, 160 unit tests, build; `npm run demo` 3/3; `npm run mcp:smoke` (now also checks that loosening is refused). Live: LAN address refuses the connection, rebound Host gets 403; the review's F19, F21, F22 and F26 texts plus reconstructed equivalents for F23; ADT chip 5 runs with identical block/ask reasons and costs (3 more after the last prompt edit); the three live URLs 3 times each; DEMO §2 rule flips. Extension e2e 20/20 in headless Chromium (its options-page check was a race and now polls). Web card and activity page viewed in headless Chromium with a euro page, no console errors.

Known limits:
- Live adt.com by URL is always BLOCK, but the 36-month reason was missing in 1 of 3 runs. The saved chip is steady.
- First-year total for an up-front equipment purchase counts 11 monthly charges after today; it could be 12.
- AI-directed text in phrasings that both the patterns and the model miss can still get through.

Left for a person: F30 (extension in a real Chrome window), and clearing the activity log before the demo (DEMO.md Step 0); it holds test entries from this iteration too. Rules are at their defaults.

### Same iteration, 16:10 PST — F33 and F34

- F33: after the primary model's retry fails (429, 5xx, timeout, unusable answer), or at once on 403/404, one attempt goes to `accounts/fireworks/models/glm-5p3-flash` (ID confirmed with a live call; `FIREWORKS_FALLBACK_MODEL`, empty = off). The result and log name the model that answered. Verified live with a nonexistent primary: demo 3/3 in 2.7–4.4 s. `/api/health` still reports the configured primary. The extension's check timeout is now 90 s because three 25 s attempts can exceed the old 60 s.
- F34: `src/lib/normalise-output.ts` cleans the model output before validation. Deviation from the item: only notes (`other_catches`) are dropped when the quote is missing; fees and add-ons are kept and flagged unverified, because dropping them could hide a reason to block.
- Benchmark re-run (N=10): 30/30, p50 581 ms, p95 941 ms. BENCHMARK.md, json and png updated; the earlier 28/30 run is still described.
- 169 unit tests, typecheck and build pass.

Only this iteration's files were committed; other lanes' untracked files were left alone.

ALL_DONE
