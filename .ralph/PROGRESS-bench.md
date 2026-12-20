# Lane: benchmark (scripts/bench.ts + docs/BENCHMARK.md + docs/benchmark.json + docs/benchmark.png)

## Status: done

- Wrote `scripts/bench.ts` — runs `runCheck` over the 3 saved examples, N=10 sequential live runs each, in an isolated temp `GUARDRAIL_HOME` (symlinked `.env.local`, copied `rules.json`) so the real activity log/rules are untouched. Records total latency, LLM latency, decision, expected-match and errors; computes nearest-rank p50/p95/min/max/mean; writes raw results to `docs/benchmark.json`.
- Ran `npx tsx scripts/bench.ts` live on 2026-12-20 23:48:50–23:49:15 UTC against `accounts/fireworks/routers/glm-5p3-flash-ultrafast` on Apple M3 (8 cores, 8 GB, macOS 27.3.0 arm64, Node v24.14.1). Real `data/activity_log.json` and `data/rules.json` checksums identical before/after.
- Results (total latency ms, p50 / p95 / min / max, matched):
  - 01 ADT annual contract (expected BLOCK): 597 / 1189 / 571 / 1189, 8/10 — 2 runs errored (model returned `null` quote in `other_catches`, schema rejected after 1 retry).
  - 02 Coursera Plus free trial (expected ASK): 726 / 1711 / 673 / 1711, 10/10.
  - 03 PragProg one-time (expected ALLOW): 491 / 553 / 449 / 553, 10/10.
  - Overall (28 successful runs): 597 / 1189 / 449 / 1711, 28/30 matched; 100% decision consistency among runs that produced a verdict.
- Wrote `docs/BENCHMARK.md` with date/time, model id, machine, stats, decision consistency and caveats (network variance, single machine, small N, saved-text snapshots exclude fetch time).
- Rendered `docs/benchmark.png` (p50 and p95 bar chart per example) from HTML/SVG via Playwright Chromium (Python playwright) and visually checked it.
- Committed only lane files: `scripts/bench.ts`, `docs/BENCHMARK.md`, `docs/benchmark.json`, `docs/benchmark.png`, `.ralph/PROGRESS-bench.md`.
