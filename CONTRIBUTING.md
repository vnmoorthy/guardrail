# Contributing to Guardrail

Thanks for helping. Guardrail is a small, single-user local app; keep changes focused.

## Set up

```bash
git clone https://github.com/vnmoorthy/guardrail.git && cd guardrail
npm run setup            # or: npm ci && cp .env.example .env.local
npm run dev              # http://localhost:3000 with live reload
```

## Before you open a pull request

```bash
npm run typecheck
npm test                 # unit tests, no network or key needed
npm run build            # don't run it while `npm run dev` is running in the same folder
```

CI runs exactly these on Node 22 (plus `npm run package:extension`), with no secrets and no live model
calls. Tests that call the real model (`npm run demo`, `npm run mcp:smoke`, `tests/e2e/`) are run by
hand with your own key; run the e2e specs from a separate clone so they never touch your `data/`.

## Rules of the road

- **Never commit a key.** `.env.local` and `data/` are gitignored; don't paste keys in issues either.
- Verdicts come from the deterministic rules engine (`src/lib/rules-engine.ts`), not the model. A
  change to how terms are judged needs a unit test in `tests/`.
- Every quote shown as evidence must be verified against the page text (`src/lib/evidence.ts`).
- Keep the server local-only: don't loosen the Host / Origin checks in `src/lib/api.ts`.
- Plain language in the UI: say what happened and what to do next.

## Reporting a wrong verdict

Use the "Wrong verdict" issue template with the page URL and the merchant's own words.
