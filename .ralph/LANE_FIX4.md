Correctness lane from the code review of **Guardrail**. SCOPE: src/lib/**, mcp/**, docker-compose.yml, unit tests. Don't touch src/components or src/app pages. 15 minutes, failing-first tests, no new features, no questions, push or publish, never print keys, never stop port 3000, no `npm run build` here. A page is hostile: doubt ends in ASK or BLOCK.
1. rules-engine.ts: "7-day free trial, then $2,400 per year" with a $100 limit must BLOCK: when today's charge is 0, judge the first real charge after the trial against the spending limit (also when subscriptions are allowed).
2. rules-engine.ts: "$499/month, billed annually" with no yearly total must BLOCK under a $100 limit (monthlyCost is null whenever prepaid is set, so the upfrontUnknown message is dead code).
3. evidence.ts metered detection: "Unlimited plan $120/month, extra data $15 per GB" is a $120/month subscription. Only the price's own quote may make it usage-based, and a fixed recurring price is never cleared. DigitalOcean's "$0.00595 $4.00" + per-second billing must stay usage-based.
4. store.ts loadRules: if data/rules.json exists but can't be parsed or validated, never fall back silently: agent checks return BLOCK "Your saved rules can't be read", web shows the error, and mutate/save must not overwrite the broken file without a .bak copy. A missing file still means defaults.
5. rules-engine.ts: max_price_usd also applies to the recurring charge when price_today is null.
6. store.ts markPurchased(bought: true) clears declined_at.
7. mcp update_rule: blocked_stores merges the given domains into the list; trusted_stores removes the ones left out as today.
8. docker-compose.yml: pass TZ through (`TZ: ${TZ:-UTC}`) with a comment.
Run npm run typecheck, npm test, npm run mcp:smoke, npm run demo. Commit with `git commit -m "..." -- <paths>`.
