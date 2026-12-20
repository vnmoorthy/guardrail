# Guardrail latency benchmark

Raw data: [`docs/benchmark.json`](./benchmark.json) · Chart: [`docs/benchmark.png`](./benchmark.png)

## Run details

| | |
|---|---|
| Date/time (UTC) | 2026-12-20, 23:48:50 – 23:49:15 |
| Model | `accounts/fireworks/routers/glm-5p3-flash-ultrafast` (live Fireworks API, `temperature: 0`, `reasoning_effort: low`) |
| Machine | Apple M3, 8 cores, 8 GB RAM, macOS (Darwin 27.3.0, arm64), Node v24.14.1 |
| Method | 3 saved examples × N = 10 runs each, **sequential**, via `npx tsx scripts/bench.ts` |
| Pipeline | `runCheck` on the saved example text (no network fetch): LLM extraction → evidence verification → injection scan → deterministic rules → activity log |
| Isolation | Throwaway `GUARDRAIL_HOME` temp dir with symlinked `.env.local` and copied `rules.json`; the real `data/activity_log.json` and `data/rules.json` checksums were unchanged before and after |
| Percentiles | Nearest-rank on the sorted sample (no interpolation); errors excluded from latency stats |

## Results (total end-to-end latency, ms)

| Example | Expected | Matched | p50 | p95 | min | max | mean |
|---|---|---|---|---|---|---|---|
| 01 — Annual contract (ADT monitoring) | BLOCK | 8/10 (2 errors) | 597 | 1189 | 571 | 1189 | 875 |
| 02 — Free trial (Coursera Plus) | ASK | 10/10 | 726 | 1711 | 673 | 1711 | 831 |
| 03 — One-time purchase (PragProg ebook) | ALLOW | 10/10 | 491 | 553 | 449 | 553 | 493 |
| **Overall (28 successful runs)** | | **28/30** | **597** | **1189** | **449** | **1711** | **723** |

LLM call latency accounts for almost all of the total (overall p50 595 ms, p95 1172 ms, min 446 ms, max 1590 ms); non-LLM overhead (evidence check, injection scan, rules, logging) was 1–48 ms on 27 of 28 runs, and 121 ms on the slowest Coursera run (cause not measured; likely logging or scheduler jitter).

## Decision consistency

- Example 01 (ADT annual contract): **8/10 matched** (expected BLOCK). All 8 successful calls returned BLOCK. The other 2 calls errored after the built-in retry: the model returned a `null` quote inside `other_catches`, which failed strict schema validation (`other_catches.2.quote: expected string, received null`), so no decision was produced.
- Example 02 (Coursera Plus free trial): **10/10 matched** (all ASK).
- Example 03 (PragProg one-time purchase): **10/10 matched** (all ALLOW).
- Overall: **28/30 runs matched expected**; among the 28 runs that produced a verdict, decisions were 100% consistent (8 BLOCK, 10 ASK, 10 ALLOW).

## Caveats

- **Network variance**: latency is dominated by the remote Fireworks API and includes internet round-trip time from this machine; values will vary by location, time of day and provider load. A few runs were ~2× the median (e.g. Coursera run 9 at 1711 ms, ADT runs at ~1170 ms vs ~575 ms), which is normal provider/network jitter.
- **Small sample, single machine**: N = 10 per example on one laptop is enough to show typical latency and stability, not a statistically robust distribution; p95 with n = 10 is effectively the max.
- **No page fetch**: examples are run from saved text snapshots, so fetching/HTML extraction time is not included. A live URL check adds one HTTP fetch.
- **Model-dependent**: numbers apply only to the model and settings above; other models or reasoning-effort settings will differ.
- **Error path**: the 2 ADT errors are real failures from the run (schema validation after one retry), not excluded from consistency counts; they are only excluded from latency percentiles.
