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

## Re-run to confirm the ADT errors (2026-12-21 00:04:38–00:04:58 UTC)

- Re-ran `npx tsx scripts/bench.ts` (N=10 per example, live Fireworks `accounts/fireworks/routers/glm-5p3-flash-ultrafast`, Node v24.14.1, Apple M3). Real `data/activity_log.json` and `data/rules.json` checksums unchanged before/after.
- ADT errors did NOT reproduce: 10/10 BLOCK on example 01, 10/10 ASK on 02, 10/10 ALLOW on 03 — 30/30 matched expected, 0 errors.
- Latency (total, ms): 01 p50 651 / p95 943 (min 596, max 943); 02 p50 734 / p95 802 (min 713, max 802); 03 p50 475 / p95 531 (min 459, max 531); overall p50 651 / p95 802 (min 459, max 943). LLM latency overall p50 649 / p95 801.
- Context: the earlier null-quote failures are handled by `src/lib/normalise-output.ts` (added by another lane after the first run); a post-fix run at 00:03:47 UTC also matched 30/30 (p50 581, p95 941). Both post-fix runs are recorded in `docs/BENCHMARK.md`.
- Updated `docs/benchmark.json` (this run's raw data), `docs/BENCHMARK.md` and `docs/benchmark.png` (re-rendered with p50 651/734/475 and p95 943/802/531) so all three agree.
