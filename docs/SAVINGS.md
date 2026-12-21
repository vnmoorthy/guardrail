# What a check costs

Measured 2026-12-21 with `npm run savings`: the three saved examples in `examples/`, 5 live runs each, through the real check pipeline (`runCheck`) on Fireworks (`accounts/fireworks/routers/glm-5p3-flash-ultrafast`). 15 runs succeeded, 0 failed. Raw numbers: [savings.json](savings.json).

## Method

- Token counts are the ones Fireworks returns on every response (`usage.prompt_tokens`, `usage.completion_tokens`, `usage.prompt_tokens_details.cached_tokens`), summed over every billed attempt in the check, retries and fallback included, each priced at its own model.
- Fireworks cost: uncached input at the input rate, cached input at the cached rate, output at the output rate.
- Claude Opus 5.5: the same token counts at its list prices, every input token at the normal input rate.
- "Times cheaper" prices every input token at the normal input rate on both sides, so Fireworks' caching never inflates it.

## Results (mean per check)

| Example | Input tokens (cached) | Output tokens | Cost per check, Fireworks | Same tokens, Opus 5.5 | Times cheaper |
|---|---:|---:|---:|---:|---:|
| 01-annual-contract-adt-monitoring | 1,839 (0) | 444 | $0.0005 | $0.016 | 32.6x |
| 02-free-trial-coursera-plus | 2,051 (2,048) | 520 | $0.00032 | $0.019 | 32.8x |
| 03-one-time-purchase-pragprog | 1,859 (0) | 348 | $0.00045 | $0.014 | 31.8x |
| all checks | 1,916 (683) | 438 | $0.00042 | $0.016 | 32.4x |

## At scale

| Checks | Fireworks | Same tokens on Claude Opus 5.5 |
|---:|---:|---:|
| 1,000 | $0.42 | $16.42 |
| 1,000,000 | $424.30 | $16,416 |

## Prices (USD per 1M tokens, read 2026-12-20)

| Model | Input | Cached input | Output | Source |
|---|---:|---:|---:|---|
| GLM 5.3 Flash Ultra-fast (Fireworks) | 0.15 | 0.03 | 0.5 | `nexus model list` |
| GLM 5.3 Flash (Fireworks) | 0.15 | 0.03 | 0.5 | `nexus model list`; https://fireworks.ai/models/fireworks/glm-5p3-flash |
| Claude Opus 5.5 | 4 | not used | 20 | https://platform.claude.com/docs/en/about-claude/pricing |

## Limits

- These are list prices, not an invoice.
- The same token counts are assumed for Opus. Claude's tokenizer produces more tokens for the same text, so the real Opus cost would likely be higher.
- We did not run the checks on Opus or compare its quality.
- This is the model cost only: no hosting, fetching or other infrastructure.
