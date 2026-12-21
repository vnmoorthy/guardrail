# Polish lane A (core): F35, F36, F38, F39

2026-12-20, 16:57–17:09 PST. Scope: src/lib, src/app/api, mcp, extension, scripts, DEMO.md, unit tests.

## F38: first-year breakdown (committed first, eba8c24)
- `CostSummary.first_year_breakdown: string | null` is set by `computeCosts` in `src/lib/rules-engine.ts`. It is null when there is no total.
- Examples, from tests and live runs:
  - `"12 × $22.99"`
  - `"$599.00 today + 11 × $49.99"`
  - `"11 × $10.00 after a 30-day free trial"`
  - `"$50.00 + $5.00 shipping"` (one named fee uses its name, more than one says "fees")
  - `"$39.99"`
  - `"$120.00"` (annual plan)
- Lane B: render this as the hover/tap text on the first-year total.

## F35: early-cancellation fee wording, and a check of every reason template
- A numeric fee, or text that is a clear amount ("$1,200", "59.99"), gives "Cancelling early costs $X; your rules block early-cancellation fees."
- Short amount-led text ("50% of remaining payments") gives "Cancelling early costs 50% of remaining payments; …".
- Anything else ("Early cancel fees apply; …", "Fees may apply") gives "This plan has an early-cancellation fee; your rules block those." The evidence quote still carries the page's own wording.
- Other templates I checked and changed:
  - The subscription reason no longer says "(other billing)".
  - The pre-ticked add-on reason uses singular or plural ("An add-on is pre-selected … Untick it …" / "2 add-ons are …").
- Templates I checked and left alone: budget, today's charge, trial, added fees, price cap, cancel method, no price, unverified price, AI-directed text.

## F36: pluralization
- `plural()` helper. The commitment reason now reads "36 months … 1 month".
- No "(s)" is left in src/lib, src/app/api, mcp, extension or scripts. The .ics reminders already pluralized "day".
- Tests cover 1, 0 and 36 months and 1 or 2 add-ons.

## F39: malformed answers under concurrent load
- Code reading: since F33/F34, `extractTerms` makes up to 3 attempts. A malformed, empty or invalid answer, a 429/5xx or a timeout from the primary is retried once, then the fallback model gets one attempt. Unit tests cover the retry and the fallback (`tests/llm.test.ts`).
- Load runs, live, calling `extractTerms` directly with 6 parallel calls per round (scratch script outside the repo):
  - Mixed examples, 3 rounds: 18/18 OK, 18 HTTP calls, 0 non-2xx, 0 retries needed.
  - ADT only, 3 rounds: 18/18 OK, 18 calls, 0 retries.
- The e2e lane's 502s did not reproduce. They were most likely the null-quote validation failure that F34 fixed: it was reported with the same message and also hit ADT.
- I did not add a 4th attempt. The worst case (3 × 25 s) is already close to the extension's 90 s timeout.
- Only one "before" run was possible, because the fix already existed. These runs did not go through the HTTP route. The route only maps `llm_failed` to 502.
- DEMO.md updates:
  - §1: PragProg now shows its one fine-print note ("No discounts allowed") instead of "No catches found".
  - ADT reason wording updated to F35/F36.
  - The breakdown text is mentioned.
  - The MCP expected output in §3 is updated too.

## Verified
- `npm run typecheck`: clean.
- `npm test`: 174 passed.
- `npm run demo`: 3/3 (ADT BLOCK 765 ms, Coursera ASK 707 ms, PragProg ALLOW 860 ms).
- Live ADT reasons after the change: "This locks you in for 36 months; your maximum commitment is 1 month." and "This plan has an early-cancellation fee; your rules block those."
