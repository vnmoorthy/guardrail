# Guardrail Enforce (experimental)

A Claude Code **PreToolUse hook** that can refuse a purchase action. Hooks run
outside the model, so an agent can't talk its way past this the way it can
ignore an MCP tool's advice.

**Status: experimental.** It is a keyword gate over the tool input, not a
general purchase detector. Treat it as a tripwire that catches the common case,
not a guarantee.

## What it stops

- **Browser-control tools** whose name contains `claude-in-chrome`,
  `Claude_Browser`, `playwright`, `puppeteer`, `browser` or `computer`:
  a click/submit/tap, or a key press of Enter, whose `text`, `action_summary`,
  `element`, `selector`, `description`, `label` or `name` says one of:
  buy, pay, place order, subscribe, start trial, confirm purchase, checkout,
  check out, complete order, book now, purchase.
- **`browser_batch`** (and `actions`/`steps` lists): every inner action is
  inspected, so a buy click hidden in a batch is caught.
- **`Bash`**: only obvious payment API calls — a POST (or curl `-d`/`--data`,
  which defaults to POST) to a `stripe.com` or `paypal.com` URL whose path
  contains `checkout` or `charge`.

For a purchase action it reads `data/rules.json` and `data/activity_log.json`
from the Guardrail folder (`GUARDRAIL_HOME`, else the repo this hook lives in):

- **Allowed** (silently — normal permission prompts still apply) only when the
  most recent agent check (`source: "mcp"`) within the last **15 minutes** is
  `ALLOW`, or has an approval (`override`) entry. If the tool input names a
  store (a URL in the input), the check must be for that store; if the store
  can't be determined (bare Playwright clicks with no URL, Bash payment calls),
  the most recent agent check overall is used.
- **Denied** with the official `hookSpecificOutput` / `permissionDecision:
  "deny"` format otherwise: paused agent buying, `BLOCK`, `ASK` without an
  approval, no fresh check, a check for another store, or an unreadable
  `rules.json` or missing/unreadable activity log (fail closed for purchase
  actions only). A missing `rules.json` is the normal new-user state: defaults
  apply, nothing is paused, and an ALLOW is not denied for it.
- Everything else exits 0 with **no output**, so Claude Code's normal
  permission flow runs unchanged.

The deny reason tells the agent to call `check_purchase` first or show the user
the Guardrail verdict.

## Install

```bash
npm run install:hook -- --project        # <this folder>/.claude/settings.json (default)
npm run install:hook -- --user           # ~/.claude/settings.json
npm run install:hook -- --print          # show the exact change, write nothing
npm run install:hook -- --uninstall      # remove it (other hooks untouched)
```

It prints the exact resulting `settings.json`, asks `y/N`, backs up the
existing file (`settings.json.bak-<time>`), and merges without touching other
hooks or settings. Restart Claude Code (or run `/hooks`) after installing.

The hook command is `node "<abs path>/hooks/guardrail-gate.mjs"`; the matcher
covers `Bash` and tool names containing browser/chrome/playwright/puppeteer/
computer. The gate itself is plain Node, no dependencies, and reads only stdin
plus the two JSON files.

## What it can't do (honestly)

- **Other agents.** It only runs inside Claude Code (and only where the hook is
  installed). Cursor, Codex, ChatGPT, a script, or a raw API call is unaffected.
- **Purchases worded in ways it doesn't recognise.** It matches a fixed word
  list. "Get it", "Continue", "Confirm", a foreign language, an icon-only
  button, or "Complete my enrolment" will pass.
- **Clicks by bare coordinates with no description.** A `left_click` with only
  `coordinate: [x, y]` and no purchase word in its text/summary can't be told
  apart from any other click. Same for `computer` screenshots/clicks on a
  checkout button you can't see in the input.
- **Multi-step flows that never say the word.** Filling a card form and
  pressing a button labelled "Go" is not caught.
- **A user who removes or disables it.** `--uninstall`, editing
  `settings.json`, or `--no-hooks` turns it off. It is a guardrail, not a lock.
- **Stores it can't identify.** The domain match is a small built-in suffix
  list (not the full Public Suffix List), and many browser tool inputs carry
  no URL at all — then any fresh agent ALLOW counts, not one for that store.
- **Approval is not freshness-checked separately**: a check must be under 15
  minutes old; the approval entry for that check is then accepted.
- **Bash coverage is narrow**: only Stripe/PayPal `checkout`/`charge` URLs with
  a POST-ish call. `payment_intents`, SDK calls, browser `fetch()` in
  `browser_evaluate`, and other processors are not matched.

## Tests

`tests/hook.test.ts` covers buy click with no check, ALLOW, expired ALLOW,
ASK, ASK-then-approved, BLOCK, paused, other store, batch with a hidden buy
click, unrelated click, "Buy" in a non-browser tool, broken/missing data, Bash
payment calls, and the installer against temp files only.
