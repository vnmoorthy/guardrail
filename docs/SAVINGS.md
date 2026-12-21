# What a check costs

Measured 2026-12-21 with `npm run savings`: the three saved examples in `examples/`, 5 live runs each, through the real check pipeline (`runCheck`) on Fireworks (`accounts/fireworks/routers/glm-5p3-flash-ultrafast`). 15 runs succeeded, 0 failed. Raw numbers: [savings.json](savings.json).

## Why two Claude models

Claude Fable 5.2 is Anthropic's top model, so it is the headline. Claude Opus 5.5 sits right next to it at half Fable's list prices, so nobody can say we picked the most expensive model to look good; Opus 5.5 is also the model much of this project was coded with. Guardrail runs its checks on neither: every check runs on Fireworks.

## Method

- Token counts are the ones Fireworks returns on every response (`usage.prompt_tokens`, `usage.completion_tokens`, `usage.prompt_tokens_details.cached_tokens`), summed over every billed attempt in the check, retries and fallback included, each priced at its own model.
- Fireworks cost: uncached input at the input rate, cached input at the cached rate, output at the output rate.
- Claude Fable 5.2 and Claude Opus 5.5: the same token counts at each model's list prices, every input token at the normal input rate.
- "Times cheaper" prices every input token at the normal input rate on both sides, so Fireworks' caching never inflates it.

## Results (mean per check)

| Example | Input tokens (cached) | Output tokens | Cost per check, Fireworks | Same tokens, Fable 5.2 | Same tokens, Opus 5.5 | Times cheaper (Fable / Opus) |
|---|---:|---:|---:|---:|---:|---:|
| 01-annual-contract-adt-monitoring | 1,839 (0) | 445 | $0.0005 | $0.032 | $0.016 | 65.2x / 32.6x |
| 02-free-trial-coursera-plus | 2,051 (2,048) | 523 | $0.00032 | $0.037 | $0.019 | 65.6x / 32.8x |
| 03-one-time-purchase-pragprog | 1,859 (0) | 356 | $0.00046 | $0.029 | $0.015 | 63.7x / 31.9x |
| all checks | 1,916 (683) | 441 | $0.00043 | $0.033 | $0.016 | 64.9x / 32.5x |

## At scale

| Checks | Fireworks | Same tokens on Claude Fable 5.2 | Same tokens on Claude Opus 5.5 |
|---:|---:|---:|---:|
| 1,000 | $0.43 | $32.98 | $16.49 |
| 1,000,000 | $426.13 | $32,979 | $16,489 |

## Prices (USD per 1M tokens, read 2026-12-20)

| Model | Input | Cached input | Output | Source |
|---|---:|---:|---:|---|
| GLM 5.3 Flash Ultra-fast (Fireworks) | 0.15 | 0.03 | 0.5 | `nexus model list` |
| GLM 5.3 Flash (Fireworks) | 0.15 | 0.03 | 0.5 | `nexus model list`; https://fireworks.ai/models/fireworks/glm-5p3-flash |
| Claude Fable 5.2 | 8 | not used | 40 | https://platform.claude.com/docs/en/about-claude/pricing |
| Claude Opus 5.5 | 4 | not used | 20 | https://platform.claude.com/docs/en/about-claude/pricing |

## Limits

- These are list prices, not an invoice.
- The same token counts are assumed for both Claude models. Claude's tokenizer produces more tokens for the same text, so the real Claude cost would likely be higher.
- We did not run the checks on either Claude model or compare their quality.
- This is the model cost only: no hosting, fetching or other infrastructure.
