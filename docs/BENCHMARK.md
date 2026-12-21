# Guardrail latency benchmark

Raw data: [`docs/benchmark.json`](./benchmark.json) · Chart: [`docs/benchmark.png`](./benchmark.png) (drawn from the 00:04 UTC run; not regenerated for the run below)

## Run details

| | |
|---|---|
| Date/time (UTC) | 2026-12-21, 01:33:33 – 01:33:54 |
| Model | `accounts/fireworks/routers/glm-5p3-flash-ultrafast` (live Fireworks API, `temperature: 0`, `reasoning_effort: low`) |
| Machine | Apple M3, 8 cores, 8 GB RAM, macOS (Darwin 27.3.0, arm64), Node v24.14.1 |
| Method | 3 saved examples × N = 10 runs each, **sequential**, via `npx tsx scripts/bench.ts` |
| Pipeline | `runCheck` on the saved example text (no network fetch): LLM extraction → output clean-up → evidence verification → injection scan → deterministic rules → activity log |
| Isolation | Throwaway `GUARDRAIL_HOME` temp dir with symlinked `.env.local` and copied `rules.json`, so the real activity log and rules are not used |
| Percentiles | Nearest-rank on the sorted sample (no interpolation); errors excluded from latency stats |

## Results (total end-to-end latency, ms)

| Example | Expected | Matched | p50 | p95 | min | max | mean |
|---|---|---|---|---|---|---|---|
| 01 — Annual contract (ADT monitoring) | BLOCK | 10/10 | 688 | 913 | 653 | 913 | 716 |
| 02 — Free trial (Coursera Plus) | ASK | 10/10 | 742 | 794 | 699 | 794 | 746 |
| 03 — One-time purchase (PragProg ebook) | ALLOW | 10/10 | 597 | 957 | 576 | 957 | 635 |
| **Overall (30 runs)** | | **30/30** | **689** | **913** | **576** | **957** | **699** |

LLM call latency accounts for almost all of the total (overall p50 686 ms, p95 810 ms, min 575 ms, max 955 ms). Everything else (clean-up, evidence check, injection scan, rules, logging) took 1–5 ms on 25 of 30 runs, and 16, 21, 23, 44 and 103 ms on the other five.

### What changed in this run

This run follows the accuracy changes of 2026-12-21: the extractor now keeps words in document order, the examples were re-fetched (Coursera and PragProg; ADT refused automated access with HTTP 403, so its excerpt is the earlier fetch, trimmed), and the model now also returns a refund window, up to 4 plans, the up-front charge of prepaid terms, and usage/no-card flags. Overall p50 was 689 ms against 651 ms in the previous run, and p95 913 ms against 802 ms, still well under the 1.5 s target. That p50 is slightly above the earlier re-runs (581–651 ms); with N = 10 against a remote API, this run cannot separate a cost of the longer output from network variation.

## Decision consistency

All 30 runs matched the expected decision (10 BLOCK, 10 ASK, 10 ALLOW), with no errors. All were answered by the primary model; the fallback model was not used.

### ADT errors and earlier runs

A first run on 2026-12-20 at 23:48 UTC matched 28/30. Two ADT runs produced no verdict: the model returned a `null` quote inside `other_catches`, which failed strict validation even after the retry. The model's output is now cleaned up before validation (`src/lib/normalise-output.ts`): a note without a quote is dropped, and a fee or add-on without a quote is kept and marked as unverified. That first run's p50 / p95 were 597 / 1189 ms.

Two re-runs after that fix both matched 30/30 with no ADT errors:
- 2026-12-21 00:03:47–00:04:06 UTC (Node v24.22.2): 10/10 per example, p50 581 ms, p95 941 ms, max 1109 ms.
- 2026-12-21 00:04:38–00:04:58 UTC (Node v24.14.1): 10/10 per example, p50 651 ms, p95 802 ms, max 943 ms.
- 2026-12-21 01:33:33–01:33:54 UTC (Node v24.14.1, after the accuracy changes; the run recorded in `docs/benchmark.json` and the table above): 10/10 per example, p50 689 ms, p95 913 ms, max 957 ms.

The ADT schema-validation error has not reproduced since the output clean-up was added. The prompt and rules also changed between the first run and the re-runs, and latency differences between runs are within normal network variation.

## Caveats

- **Network variance**: latency is dominated by the remote Fireworks API and includes internet round-trip time from this machine; values will vary by location, time of day and provider load. A few runs were well above the median (for example PragProg run 9 at 957 ms against a 597 ms median).
- **Small sample, single machine**: N = 10 per example on one laptop is enough to show typical latency and stability, not a statistically robust distribution; p95 with n = 10 is effectively the max.
- **No page fetch**: examples are run from saved text snapshots, so fetching/HTML extraction time is not included. A live URL check adds one HTTP fetch.
- **Model-dependent**: numbers apply only to the model and settings above; other models or reasoning-effort settings will differ.
- **Fallback model**: when the primary model is unavailable, checks use `accounts/fireworks/models/glm-5p3-flash`, which this benchmark does not measure. One demo pass with the primary disabled took 2.7–4.4 s per check.
