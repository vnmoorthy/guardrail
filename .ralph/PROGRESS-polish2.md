# PROGRESS: final polish lane 2 (2026-12-20)

Commits: f37ce86 (honesty + verdict/activity UX), 6494df1 (Connect + docs), plus the test/progress commit that adds this file.

## A. Honesty
1. **Verdict money is final at once.** Removed the count-up on the first-year figure, the bar-fill animation and the staggered reason reveal. The card renders all totals and reasons in their final state. Only the stamp (`animate-stamp`) still animates. The home replay already reveals its totals with a fade (no counting) and was left as is.
2. **No more "About 23×".** The line under the bars now reads "$49.99 a month on the page. $1,148.89 in the first year, estimated at the listed price." (`priceWords` in `src/components/verdict-limits.ts`.)
3. Example cards say **"See the check"** (and their accessible names end "— see the check"). The e2e helpers were updated to match.
4. Hero headline kept. The sentence under it now starts "Connected agents check with Guardrail before they pay." The closing section is now "Set your rules once. Check before anyone pays.", and it says Guardrail checks what you or a connected agent bring to it and can't see purchases that skip it. The footer says the same.
5. Activity says what is stored: site, request, price and verdict, on this computer; never the page text or the quotes (page intro and empty state). Counts: the Checks tile counts checks; when there are approvals, its hint says "pages checked; with N approvals, M log entries", so it matches the "All" chip (checks + approvals).

## B. UX
1. Each failed (Block/Ask) rule shows **"Your limit … · This page … · Change rule"**. The link goes to `/rules#rule-…`. RulesForm scrolls to and focuses that rule after it loads, and the Subscriptions fieldset got `id="rule-subscriptions"`. The limits come from `GET /api/rules`. For the spending limit, "This page" is the amount the engine compared, read from its own message. Mapping and tests: `verdict-limits.ts`, `tests/verdict-limits.test.ts`.
2. **Don't buy**: `markDeclined` was added to `src/lib/store.ts` (a new optional `declined_at` on log entries; declining clears an earlier purchase mark). New route `POST /api/log/decline {id, declined}`. Its checks are as strict as the current purchase route, or stricter: the same-origin web app passes, and anything else, the extension included, needs the owner token (`tests/decline-api.test.ts`).
   - On the verdict card: Block and Ask me show "Approve anyway" and "Don't buy". After approving, or on Allow, "I bought this" (calls `/api/log/purchase`). Not added to the extension.
   - On Activity, undecided Ask-me checks (no approval, no decline, not bought) come first, with an inline "Waiting for you" row: Don't buy / Approve anyway. Expanded rows have Don't buy / Undo, and the row shows a "Not buying" badge.
3. Activity prices show "$599.00 today, then $49.99/mo" when both exist and differ (`entryPrice`).
4. **Coming up in the next 14 days**: renewals of purchases you marked "I bought this", counted on the calendar from the day you marked them (month-end clamped). Hidden when empty. **Trial ends are not included.** The log has no trial length (check.ts, which writes the log, belongs to another lane). The card says that a trial moves the date.
5. Connect: the model id is behind a "Which model?" details toggle. The Chrome tab says the extension sends a page to Guardrail only when you click (the toolbar icon or its pill). That matches `extension/content.js`: the content script looks at the page locally to decide whether to show the pill, and sends nothing until a click. It does not claim it never reads the page.
6. The test prompt is now "Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus", on Connect and in the DEMO.md §3 MCP section and the README MCP section. **Checked live on the isolated copy:** Balanced → ASK (subscription + trial converts); Strict preset → BLOCK ($59/mo over $50, subscriptions blocked). ADT is kept as the saved example. DEMO.md says adt.com now refuses automated requests (403), and the compare_options and curl fallback notes were adjusted.

## C. Look and tests
- Isolated copy at /tmp/gr-p2/app on port 3540 (the owner's :3000 server was not touched). Note: the dev server only serves its client JS to `localhost`, not `127.0.0.1`, so `playwright.p2.config.ts` there uses `http://localhost:3540`.
- Unit: `tests/decline-api.test.ts` (4), `tests/verdict-limits.test.ts` (4), `tests/activity-utils.test.ts` (6) pass.
- e2e: see "Results" below.

## Results
- `npx vitest run`: 22 files, 383 tests pass (the tree includes other lanes' work in progress). `tsc --noEmit`: clean for this lane. The only errors are in `tests/sec2.test.ts`, which belongs to the correctness lane and is in progress.
- Playwright on :3540, all specs: pages 8/8; decide 3/3; controls 2/2; verdict-actions, activity and rules pass. Two failures remain in `home.spec.ts`, both on the **live ADT example**, and neither comes from this lane:
  - "ADT chip → BLOCK with evidence quotes" expects the 36-month reason. The model sometimes leaves it out (DEMO.md already records 1 run in 3), and it passed on other runs today.
  - "at 1440x900 … first-year breakdown" expects `$599.00 today + 11 × $49.99`. In one run the card showed First-year total "—", and in my screenshot run it showed "12 × $49.99 + $599.00 required pro installed system purchase" ($1,198.88). This follows from the correctness lane's new first-year rules (acb0277) and model variance. I did not loosen the test; the owners of `src/lib` should decide what ADT's first year should be.
- Test fixes: `controls.spec.ts` now sends its blocked-store check with the app Origin. Since ae7bdee, a request with no Origin counts as an agent while paused, so the pause reason alone answered. It also resets afterwards. `resetServer` now also unpauses and clears the store lists, because Reset keeps them on purpose and a failed controls test used to leave adt.com blocked for every later spec.
- `extension/tools/e2e.mjs http://localhost:3540`: every step PASS (pill, popup verdict, copy, .ics, approve two-step, logs, offline, no page errors).
- Screenshots: /tmp/gr-p2/shots, 54 shots. Pages: home, rules, activity, connect × 1440/768/375 × light/dark. Verdicts: ADT, Coursera, PragProg, a no-price page (adobe.com, now a 403 "Couldn't read that page" with the paste box) and an unreachable host, each × 3 widths × 2 themes. Horizontal overflow: none (scrollWidth equals the viewport everywhere). The elements flagged past the edge are all inside clipped or scrolling containers: the decorative closing stamp (`overflow-hidden`), the Connect tab strip (`overflow-x-auto`), code blocks and truncated rows. Looked at: Connect 375 dark, Activity 375 light, ADT verdict 375 dark, no-price 1440 light. No overlap or contrast problems found.

## Not done
- Trial-end dates in "Coming up": the log has no trial length (needs `trial_days` written by check.ts → correctness lane).
- At 375px the "Your limit · This page · Change rule" line wraps onto 2–3 lines with a separator at a line end. It reads fine, but it could be stacked.
