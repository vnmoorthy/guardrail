# Guardrail latency benchmark

Raw data: [`docs/benchmark.json`](./benchmark.json) · Chart: [`docs/benchmark.png`](./benchmark.png)

## Run details

| | |
|---|---|
| Date/time (UTC) | 2026-12-21, 00:03:47 – 00:04:06 |
| Model | `accounts/fireworks/routers/glm-5p3-flash-ultrafast` (live Fireworks API, `temperature: 0`, `reasoning_effort: low`) |
| Machine | Apple M3, 8 cores, 8 GB RAM, macOS (Darwin 27.3.0, arm64), Node v24.22.2 |
| Method | 3 saved examples × N = 10 runs each, **sequential**, via `npx tsx scripts/bench.ts` |
| Pipeline | `runCheck` on the saved example text (no network fetch): LLM extraction → output clean-up → evidence verification → injection scan → deterministic rules → activity log |
| Isolation | Throwaway `GUARDRAIL_HOME` temp dir with symlinked `.env.local` and copied `rules.json`, so the real activity log and rules are not used |
| Percentiles | Nearest-rank on the sorted sample (no interpolation); errors excluded from latency stats |

## Results (total end-to-end latency, ms)

| Example | Expected | Matched | p50 | p95 | min | max | mean |
|---|---|---|---|---|---|---|---|
| 01 — Annual contract (ADT monitoring) | BLOCK | 10/10 | 581 | 941 | 544 | 941 | 664 |
| 02 — Free trial (Coursera Plus) | ASK | 10/10 | 698 | 1109 | 666 | 1109 | 745 |
| 03 — One-time purchase (PragProg ebook) | ALLOW | 10/10 | 511 | 536 | 483 | 536 | 511 |
| **Overall (30 runs)** | | **30/30** | **581** | **941** | **483** | **1109** | **640** |

LLM call latency accounts for almost all of the total (overall p50 579 ms, p95 912 ms, min 479 ms, max 1108 ms). Everything else (clean-up, evidence check, injection scan, rules, logging) took 0–7 ms on 28 of 30 runs, and 34 ms and 82 ms on the other two.

## Decision consistency

All 30 runs matched the expected decision (10 BLOCK, 10 ASK, 10 ALLOW), with no errors. All were answered by the primary model; the fallback model was not used.

### Earlier run and what changed

A first run on 2026-12-20 at 23:48 UTC matched 28/30. Two ADT runs produced no verdict: the model returned a `null` quote inside `other_catches`, which failed strict validation even after the retry. The model's output is now cleaned up before validation (`src/lib/normalise-output.ts`): a note without a quote is dropped, and a fee or add-on without a quote is kept and marked as unverified. That run's p50 / p95 were 597 / 1189 ms. The prompt and rules also changed between the two runs, and the latency difference is within normal network variation.

## Caveats

- **Network variance**: latency is dominated by the remote Fireworks API and includes internet round-trip time from this machine; values will vary by location, time of day and provider load. A few runs were well above the median (for example Coursera run 6 at 1109 ms against 698 ms).
- **Small sample, single machine**: N = 10 per example on one laptop is enough to show typical latency and stability, not a statistically robust distribution; p95 with n = 10 is effectively the max.
- **No page fetch**: examples are run from saved text snapshots, so fetching/HTML extraction time is not included. A live URL check adds one HTTP fetch.
- **Model-dependent**: numbers apply only to the model and settings above; other models or reasoning-effort settings will differ.
- **Fallback model**: when the primary model is unavailable, checks use `accounts/fireworks/models/glm-5p3-flash`, which this benchmark does not measure. One demo pass with the primary disabled took 2.7–4.4 s per check.
