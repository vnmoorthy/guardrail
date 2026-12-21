Final polish lane for **Guardrail**. Read .ralph/DESIGN_DIRECTION.md, .ralph/PROGRESS-accuracy.md, .ralph/PROGRESS-controls.md and the code. The accuracy and controls lanes have finished; a deploy lane owns package.json, Dockerfile, scripts/{setup,doctor,package-extension}.mjs, INSTALL.md, .github: don't touch those. FEATURE FREEZE after this: small, finished changes only, 25 minutes, commit after each group. The owner's dev server is on port 3000: never stop it, never run `npm run build` here; use an isolated copy (port 3540) for anything that writes data. Unit + e2e tests for changes. Never print keys/tokens. No questions, push or publish.

A. Honesty (first):
1. Verdict: never animate a money value through wrong numbers. Show final totals and all reasons immediately; only the stamp and highlighter may animate. Same for the home replay totals (reveal, don't count).
2. Remove "About 23× the price on the page". Say it like "$49.99 a month on the page. $1,148.89 in the first year."
3. Card link "See what it hides" becomes "See the check" for all examples.
4. Closing section and footer copy must not promise control over every agent: Guardrail checks what you or a connected agent bring to it. Keep the hero headline, but make the sentence under it say connected agents check with Guardrail before they pay.
5. Activity: say what is stored (site, request, price, verdict; never page text). Count checks and approvals consistently (163 vs 167).
6. Intro price then renewal: "Cost for 6 months: $71.94, then renews to monthly plan at $12.99/month" is $149.88 for the first year, not 2 × $71.94. Compute it when the page states the renewal price and period; otherwise say the renewal price isn't shown.
7. Per-second/usage billing (DigitalOcean droplets: "moving to per-second billing", "$0.00595 $4.00") must not show "$4.00 due today": say "billed by usage, up to $4.00 a month" when the page supports it.

B. UX from competitor patterns:
1. Each failed rule on the verdict shows "Your limit $100 · This page $599 · Change rule" (links to that rule).
2. "Don't buy" next to "Approve anyway": records the decision in the log. "I bought this" after approving or on Allow, using the controls lane's API. On Activity, undecided Ask-me items come first with these actions.
3. Activity rows show "$599 today, then $49.99/mo" when both exist.
4. Activity: "Coming up": trial ends and renewals in the next 14 days for purchases the user confirmed, by real calendar dates; hide when empty.
5. Connect: hide the raw model path behind a details toggle; Chrome tab says it reads a page only when you click, if the code confirms it.
6. Connect test prompt, DEMO.md MCP section and README example: use "Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus" as the main live test (Ask me on Balanced, Block on Strict). Keep ADT as the saved example only; adt.com started refusing automated requests today, say so in DEMO.md.

C. Look at every page at 1440, 768 and 375, light and dark, with real verdicts for all three examples, a no-price page and an unreachable page. Fix anything overlapping, cramped, misaligned or low contrast. Run the whole Playwright suite in your isolated copy and extension/tools/e2e.mjs; fix failures.
Write .ralph/PROGRESS-polish2.md. Commit with `git commit -m "..." -- <paths>`.
