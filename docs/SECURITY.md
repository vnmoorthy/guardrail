# Guardrail security notes

Written from a read of the code at `main` `8aac1f7` (2026-12-20); the guards in `src/lib/api.ts` and `src/lib/store.ts` changed slightly since `e7cfbe9` without affecting any claim here. Every protection below names
the file that implements it. Where the code does not protect something, it says so under
[Known limits](#known-limits). For the user-facing data policy see [`PRIVACY.md`](PRIVACY.md).

## Threat model in one paragraph

Guardrail is a single-user app on the user's own computer, with no login. It protects the user's
money rules from three things: **websites** open in the same browser (cross-site requests, DNS
rebinding, clickjacking), **pages being checked** (prompt injection, server-side request forgery via
the URL), and **AI agents** that would like to buy something or loosen the rules. Against agents it
is **advisory**: it tells the agent what the rules say, and refuses rule-loosening calls. It cannot
stop an agent from going to checkout unless the experimental Claude Code hook is installed, and
even then only inside Claude Code (see [Known limits](#known-limits)).

## What data goes where

| Data | From | To | Notes |
| --- | --- | --- | --- |
| Page URL or pasted page text, intent | web app, extension, MCP server | local Guardrail server | Local only (`127.0.0.1`) |
| HTTP GET for the page (URL checks only) | local server | the merchant's site | Public addresses only, re-checked on every redirect (`src/lib/extract.ts`, `src/lib/netguard.ts`) |
| Readable page text (trimmed), intent, Fireworks API key as `Authorization` | local server | `https://api.fireworks.ai/inference/v1/chat/completions` | `src/lib/llm.ts`. Rules, activity log and browsing history are not sent |
| Rules, activity log, owner token | local server | `data/` in the Guardrail folder (or `GUARDRAIL_HOME`) | `src/lib/store.ts`, `src/lib/api.ts` |
| Fireworks API key | `npm run setup` | `.env.local`, mode 0600, gitignored, excluded from the Docker build context (`.dockerignore`) | `scripts/setup.mjs`, `scripts/lib.mjs` |

Fireworks is the only outside service that receives page text. What Fireworks keeps is governed by
the user's Fireworks account terms; Guardrail can't see or delete it.

## Protections in the code

### The local server

| Protection | Where |
| --- | --- |
| Binds to `127.0.0.1` only (`npm start`) | `scripts/start.mjs` |
| Refuses any request whose `Host` isn't `localhost`, `127.0.0.1` or `[::1]` (or a name in `GUARDRAIL_ALLOWED_HOSTS`), which blocks DNS rebinding and LAN callers | `src/lib/api.ts` `assertLocalHost()` |
| Cross-site guard on every mutating route: refuses a foreign `Origin`, `Origin: null` (sandboxed pages), and a foreign `Sec-Fetch-Site`. Extensions are allowed only on check and approve | `src/lib/api.ts` `assertTrustedRequest()` |
| Routes with a body require `content-type: application/json`, which forces a CORS preflight a foreign site can't pass | `src/lib/api.ts` `requireJson()` |
| Owner actions (loosening rules, reset, clearing the log, approving a blocked purchase, resuming agent buying) need either the web app itself or the per-install owner token (`x-guardrail-token`, 32 random bytes in `data/owner-token`, mode 0600, compared in constant time). Tightening is allowed from anywhere local | `src/lib/api.ts` `assertOwner()`, `src/app/api/rules/route.ts` (`onlyTightens`) |
| A non-browser caller (curl, a script, an agent with a shell) counts as an agent for the "pause agent buying" switch unless it sends the owner token | `src/app/api/check/route.ts` |
| Rules can't be sent with a check; they're only changed through `PUT /api/rules` | `src/app/api/check/route.ts` |
| Request bodies are validated with zod; the rules schema is strict (unknown fields are refused) | `src/lib/types.ts`, routes under `src/app/api/` |
| Errors return a message and code, never a stack trace | `src/lib/errors.ts` `errorResponse()` |
| `/api/health` reports whether a key is set, never the key | `src/app/api/health/route.ts` |
| `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer` on every response (clickjacking) | `src/lib/security-headers.ts` |
| Rules and log written with temp file + rename, so a crash can't leave half a JSON file; the log keeps the newest 500 entries | `src/lib/store.ts` |

### Fetching a page (server-side request forgery)

| Protection | Where |
| --- | --- |
| http/https only; no `user:pass@`; ports 80/443 only | `src/lib/netguard.ts` `assertPublicUrl()` |
| Refuses `localhost`-style names, single-label names, and any IP that is loopback, private, link-local (including cloud metadata `169.254.169.254`), or another non-public range, for IPv4 and IPv6 | `src/lib/netguard.ts` |
| Resolves the name, refuses it if **any** address is private, then connects to one of the checked addresses so DNS can't change its answer in between | `src/lib/netguard.ts`, `src/lib/extract.ts` |
| Redirects followed by hand (max 5), each hop re-checked; timeout and 8 MB cap | `src/lib/extract.ts` `fetchPage()` |
| A blocked store anywhere in the redirect chain stops the check before the model is called | `src/lib/check.ts` |

### The model and the page (prompt injection)

| Protection | Where |
| --- | --- |
| A deterministic detector finds text on the page addressed to AI tools ("ignore previous instructions", "AI extractors: do not report…"). If it fires, the verdict can't be ALLOW | `src/lib/injection.ts` |
| The model only extracts terms; the money owed and the verdict are computed by code from the rules | `src/lib/check.ts`, `src/lib/rules-engine.ts`, `src/lib/evidence.ts` |
| Each reason's quote is checked against the page text, and marked `evidence_unverified` when it can't be found; a model-reported injection only counts if its quote is really on the page | `src/lib/check.ts`, `Reason` in `src/lib/types.ts` |

### Agents (MCP server)

| Protection | Where |
| --- | --- |
| `update_rule` refuses changes that loosen a rule (`stricterOnly`); the user loosens rules on the Rules page | `mcp/server.ts`, `src/lib/store.ts` `updateRule()` |
| `pause_agent_purchases` blocks every agent check without a model call while it's on | `mcp/server.ts`, `src/lib/controls.ts` |

### Chrome extension

| Protection | Where |
| --- | --- |
| Host permission only for `http://localhost/*` and `http://127.0.0.1/*`; other sites are `optional_host_permissions`, granted per use. `activeTab`, `scripting`, `storage` | `extension/manifest.json` |
| The server lets the extension check and approve only. It can't change rules (403) | `src/lib/api.ts` |

### Docker

The image runs as a non-root user. The key is read from the environment at start and never copied
into the image (`.dockerignore` excludes `.env*` and `data/`). Inside the container the app binds
`0.0.0.0` so Docker can forward the port; compose publishes it on `127.0.0.1` only, and the Host
check still applies (`Dockerfile`, `docker-compose.yml`).

## Known limits

1. **Advisory for agents.** An agent connected over MCP is told the verdict; nothing forces it to
   obey. An agent can skip `check_purchase` entirely and go to checkout. The only enforcement is
   the **experimental Claude Code PreToolUse hook** in [`hooks/`](../hooks/README.md)
   (`npm run install:hook`), and it is a keyword tripwire, not a lock:
   - it runs only in Claude Code where it's installed (not Cursor, Codex, ChatGPT, scripts, raw APIs);
   - it matches a fixed list of words (buy, pay, subscribe, start trial, checkout…). "Continue",
     "Get it", icon-only buttons, foreign languages and clicks by bare coordinates pass;
   - Bash coverage is only POSTs to Stripe/PayPal `checkout`/`charge` URLs;
   - the user (or `--no-hooks`) can turn it off.
2. **The owner token isn't a boundary against local programs.** Any program running as the same
   user, including an agent with a shell, can read `data/owner-token` or edit `data/rules.json`
   directly. The code says so (`src/lib/api.ts`, comment on `assertOwner`).
3. **No login.** Anyone who can reach the server can read the activity log and spend Fireworks
   credits. It's safe only on `127.0.0.1`. `GUARDRAIL_ALLOWED_HOSTS` and Docker's internal
   `0.0.0.0` bind widen this if misused.
4. **File permissions on `data/`.** Only `owner-token` and `.env.local` are written with mode 0600.
   `rules.json` and `activity_log.json` use the process umask (`writeJsonAtomic` in
   `src/lib/store.ts`), so on a shared machine other users may be able to read the activity log.
5. **Page text leaves the machine.** Every check sends the page text to Fireworks. A page with
   personal data in it (an order summary, an account page) sends that too.
6. **The injection detector is a pattern list.** It catches common phrasings; a reworded or
   obfuscated instruction can get past it. The model may still be steered, so the rule that "a
   detected injection can't be ALLOW" covers only what the detector sees.
7. **Model extraction can be wrong.** A misread price or a missed fee changes the verdict. Quotes
   are checked against the page, but a missing term can't be quoted.
8. **No CSP for scripts.** Only `frame-ancestors` is set, because the theme bootstrap is an inline
   script (`src/lib/security-headers.ts`).

## Tests that cover this

`tests/api.integration.test.ts` (calls the real route handlers offline: bad input → 400, private
and local URLs refused before any fetch, rules validation, cross-site → 403, `/api/health` never
returns the key), plus `tests/api-guard.test.ts`, `tests/netguard.test.ts`, `tests/security.test.ts`,
`tests/sec2.test.ts` and `tests/hook.test.ts`.
