# Polish lane B — web UI (F36, F37, F38)

## Changes (all inside src/app (non-api), src/components, tests/e2e)
- **F37** `src/app/page.tsx`: the hero column beside the checker is now `lg:sticky lg:top-20 lg:self-start` (and `min-w-0`), so at 1440px it stays visible beside a long verdict instead of leaving a large empty gap; mobile stays stacked (position static below `lg`). The Checker wrapper is `min-w-0`.
- **F37** `src/components/Checker.tsx`: the result wrapper uses `scroll-mt-24` (96px, clears the 56px sticky nav) and `src/components/VerdictCard.tsx` adds `scroll-mt-24` on the verdict `<article>`. Verified in Playwright: after `scrollIntoView` the verdict heading top is 117px, nav bottom 57px.
- **F38** `src/components/VerdictCard.tsx`: the "First-year total" stat shows `costs.first_year_breakdown` (from lane A, read through an optional-chained cast so the card still renders if the field is absent; accepts a string or string[]). It is always visible (so tap, hover and keyboard focus all get it) under the estimate line, e.g. "$599.00 today + 11 × $49.99" for the ADT example, with an sr-only "How this is calculated:" prefix.
- **F36 (UI scope)** `src/components/VerdictCard.tsx`: trial-reminder toast pluralizes "1 day" / "N days". `src/components/RulesForm.tsx`: commitment field suffix is "month" for 1, "months" otherwise. `src/components/Checker.tsx`: character counter says "1 character" / "N characters".
- **Mobile overflow bug from PROGRESS-e2e.md** (in scope): example chips are `max-w-full whitespace-normal text-left` (min-height kept) and the checker column is `min-w-0`; `/` at 390px now has `scrollWidth === innerWidth` (0px overflow).
- **tests/e2e**: un-fixme'd the two 390px home tests in `pages.spec.ts` (bug fixed); added a home test for the first-year breakdown + verdict header clearing the sticky nav + sticky hero at 1440px; added a rules test for month/months suffix. Not run here (no `@playwright/test` in the project); the checks were run directly with the Playwright CLI.

## Verification (isolated copy at /tmp/guardrail-polish-ui, `next dev` on 127.0.0.1:3411, live ADT check)
- `npm run typecheck` — pass.
- Playwright screenshots at 1440x900 and 390x844, light and dark, viewed: `/tmp/guardrail-shots/*.png`. No console/page errors; no horizontal overflow at either width.
  - 1440: hero sticky (`position: sticky`, top 80px) while scrolled 1231px into the verdict; verdict heading clears the nav; breakdown visible in the card.
  - 390: stacked layout (hero static, above checker), card fits viewport, breakdown visible.
- `/rules` in browser: commitment suffix reads "month" at 1 and "months" at 12.
- Dev server stopped; scratchpad copy is outside the repo.

## Noticed, out of my scope
- Lane A's rules-engine reason still reads "your maximum commitment is 1 month(s)." in the live ADT verdict (F36 in `src/lib/rules-engine.ts`); my UI copy no longer emits "(s)".
