# Guardrail Enforce — progress (experimental Claude Code PreToolUse gate)

## What was built (new files only)

- `hooks/guardrail-gate.mjs` — plain Node, no dependencies. Reads PreToolUse JSON on stdin
  (`tool_name`, `tool_input`, `cwd`). Exits silently with no decision for anything that isn't a
  purchase action. For browser-control tools (`claude-in-chrome`, `Claude_Browser`, `playwright`,
  `puppeteer`, `browser`, `computer`) it flags click/submit and Enter key actions whose
  `text` / `action_summary` / `element` / `selector` (plus `description`, `label`, `name`) says
  buy, pay, place order, subscribe, start trial, confirm purchase, checkout, check out, complete
  order, book now, purchase; `browser_batch` / `actions` / `steps` lists are scanned action by
  action. For `Bash` it only flags POST-ish calls to `stripe.com` / `paypal.com` URLs whose path
  has `checkout` or `charge`.
- Decision: reads `data/rules.json` and `data/activity_log.json` from `GUARDRAIL_HOME` or the repo
  the hook lives in. Allows (silently — normal permission flow still applies) only when the most
  recent fresh (<15 min) agent check (`source: "mcp"`) is `ALLOW` or has an `override` approval.
  Store is taken from URLs in the tool input; if undetermined (no URL, or Bash) the most recent
  agent check overall is used. Paused, BLOCK, ASK without approval, no/expired check, other store,
  or missing/unreadable data → deny with the official `hookSpecificOutput`
  `permissionDecision: "deny"` JSON (exit 0).
- `scripts/install-hook.mjs` — `--project` (default) / `--user`, `--print`, `--uninstall`. Prints
  the exact resulting settings JSON, asks y/N, backs up to `settings.json.bak-<time>`, merges
  without touching other hooks/settings, refuses to overwrite an unparseable file.
- `hooks/README.md` — what it stops and honestly what it can't (other agents, unrecognised
  wording, bare-coordinate clicks, user removing it, small suffix list, narrow Bash coverage).
  Marked experimental.
- `tests/hook.test.ts` — 31 tests, all passing (`npx vitest run tests/hook.test.ts`: 31 passed).
  Covers buy click no check, ALLOW, expired ALLOW, ASK, ASK + approval, BLOCK, paused, other store,
  batch with hidden buy click, unrelated click, "Buy" in a non-browser tool, broken/missing data,
  Bash Stripe/PayPal POST, GET, undetermined-store fallback, key Enter, and the installer against
  temp files only.
- `package.json`: one added line, `"install:hook": "node scripts/install-hook.mjs"`.

Hook format was checked first at https://code.claude.com/docs/en/hooks (PreToolUse input fields;
exit 0 + `hookSpecificOutput.hookEventName: "PreToolUse"` + `permissionDecision` /
`permissionDecisionReason`; silent exit 0 = no decision).

## End-to-end try (temp project, temp settings, fake local page)

Setup: `mktemp -d /tmp/guardrail-enforce-e2e.RmNbvw`; copied `hooks/guardrail-gate.mjs` and
`scripts/install-hook.mjs` into it; `data/rules.json` = defaults; `data/activity_log.json` = `[]`.
Ran the installer with `--project` and answered `y` via stdin → it wrote
`/private/tmp/guardrail-enforce-e2e.RmNbvw/.claude/settings.json` with matcher
`Bash|.*([Bb]rowser|[Cc]hrome|[Pp]laywright|[Pp]uppeteer|[Cc]omputer).*` and command
`node "/private/tmp/guardrail-enforce-e2e.RmNbvw/hooks/guardrail-gate.mjs"`.
Fake checkout page served on `http://127.0.0.1:55145/checkout` (HTTP 200, `<button>Buy now</button>`),
with `POST /buy` counting completed purchase requests. The exact hook command from the settings
file was run via `sh -c` with a realistic PreToolUse payload
(`mcp__claude-in-chrome__computer`, `action: "left_click"`, `text: "Buy now"`, `url` = page URL).

Exact results:

1. **No check in log** → exit 0, stdout:
   `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Guardrail has no agent check (check_purchase) in the last 15 minutes. Call check_purchase first; if the verdict is ASK or BLOCK, stop and show the user the verdict."}}`
   — 308 ms, **0 purchase requests** reached the fake page.
2. **After appending a fresh `source: "mcp"`, `decision: "ALLOW"` check** → exit 0, empty stdout
   (no decision), 272 ms → the purchase request was then sent, `POST /buy` returned 200,
   hits = **1**.
3. **With `agent_purchases_paused: true`** (same fresh ALLOW still in log) → exit 0, deny JSON:
   `"Guardrail: agent purchases are paused. Do not complete this purchase — tell the user that agent buying is paused in Guardrail."`
   — 375 ms, hits stayed **1**.
4. **Unrelated click** (`text: "Next page"`) → exit 0, empty stdout (no decision).

### Honest caveats

- This was the real installed hook command executed with a realistic PreToolUse payload and a
  real local HTTP page; it was **not** a live interactive Claude Code model session (no `claude`
  CLI session was launched, to avoid touching the owner's `~/.claude` or project settings).
- **Latency target (<150 ms) was not met in this run**: direct spawns of the hook measured
  309–941 ms and the e2e runs 272–375 ms. The machine was under heavy load from other parallel
  lanes, and Node startup dominated; the hook's own work is two small synchronous JSON reads.
  On an idle machine it should be well under 150 ms, but that was not verified here.
- The gate is a keyword tripwire, not a general purchase detector: a "Buy" button clicked by bare
  coordinates with no description, or a purchase worded differently, passes. See `hooks/README.md`.
- Never touched `~/.claude` or the real project settings; all installer/e2e writes were in temp
  directories. Port 3000 was not touched and no `npm run build` was run.
