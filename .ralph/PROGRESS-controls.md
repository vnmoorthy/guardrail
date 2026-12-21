# Spending-controls lane: progress

All four controls are built, in order. The logic is in `src/lib/controls.ts`; the API is under `src/app/api/**`; the UI is in
`src/components/{ActivityLog,RulesForm,rules/SpendingControls}.tsx`.

1. **Monthly total.** "I bought this" / "Undo" sit in each expanded check row on Activity, via `POST /api/log/purchase {id, bought}`.
   Only the web app and the extension can mark a purchase; any other client needs the owner token. The mark is stored as
   `purchased_at` on the check. `monthly_total_usd` is optional and off when absent or null. A purchase is blocked when this
   month's confirmed USD purchases plus this one would go over it, with the reason "You've confirmed $82.00 this month; this
   would make it $131.99, over your $100 total." Months use this computer's local time. Activity shows a "Confirmed this
   month" card. Purchases in other currencies or without a price are listed under "Not added". Trimming the log never drops
   a purchase confirmed in the last 62 days.
2. **Stores.** `blocked_stores` and `trusted_stores` match on the registrable domain, so subdomains count and
   adt.com.evil.io is evil.io. A small multi-part-suffix table handles domains like co.uk. Lists are capped at 100 and a
   store can only be on one list. A blocked store is a BLOCK before any fetch or model call: `precheck()` runs in
   `/api/check` and in every MCP check. A trusted store only turns the "ask before subscribing" ASK into a note. The Rules
   page can add and remove stores (`POST /api/rules/stores`). Activity rows have "Block this store". Blocking or un-trusting
   is allowed from scripts; unblocking or trusting needs the owner.
3. **Pause agent buying.** A switch at the top of Rules (`POST /api/rules/pause`): anyone local can turn it on, only the
   owner can turn it off. While it is on, every MCP check (check_purchase and compare_options) is a BLOCK, "You've paused
   agent purchases…", with no model call. A new MCP tool, `pause_agent_purchases`, turns it on only. Connect status is
   NOT done, because the Connect files are outside this lane's scope.
4. **Bought before?** Adds an ASK reason with the earlier date and amount when the same store was confirmed in the last 30
   days, or when this price is higher than the last confirmed price at that store.

Compatibility: all new rule fields are optional, so old `data/rules.json` and `rules.json` still load. A `PUT /api/rules`
without the new fields keeps the saved store lists and pause. Reset keeps the store lists and the pause, but resets the
monthly total. MCP `update_rule` stays stricter-only for the new fields too: the monthly total can be set or lowered,
blocked stores can only be added, trusted stores can only be removed, and the pause can only be turned on.
The only change to `check.ts` is one `applyControls` hook right after the verdict.

**For the verdict card (not changed: owned elsewhere):** an "I bought this" button can call
`POST /api/log/purchase {id: result.id, bought: true}` (same-origin or extension). A check stopped by precheck has
`model` = "none (stopped by your rules before reading the page)" and `llm_latency_ms` 0. VerdictCard currently shows that
as "Read by … in 0.0 s", which is worth special-casing.

Verified:
- `npm run typecheck`: clean.
- `npm test`: all pass, including the new `tests/controls.test.ts` (21) and `tests/controls-api.test.ts` (11): month
  boundaries in America/Los_Angeles, look-alikes, the 100-store limit, strictness and owner checks.
- `npm run mcp:smoke`: passed; it lists `pause_agent_purchases`.
- UI driven with Playwright (Python) on an isolated copy on port 3530: pause, add a blocked store, save the monthly
  total, I bought this / undo, and the month card. No horizontal scroll at 375 px; checked in light at 1440 and dark at
  375.
- `tests/e2e/controls.spec.ts` was added but not run: `@playwright/test` isn't installed in this repo.
