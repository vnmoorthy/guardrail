/**
 * Model prices and the cost of one check. Pure functions, no I/O.
 *
 * List prices in USD per 1M tokens, read on PRICES_READ_ON. A check's cost is
 * an estimate from list prices and the token counts Fireworks reports, not an
 * invoice.
 */

export const PRICES_READ_ON = "2026-12-20";

export type ModelPrice = {
  label: string;
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M cached input tokens (null: no separate cached rate). */
  cached_input: number | null;
  /** USD per 1M output tokens. */
  output: number;
  source: string;
};

const GLM_SOURCE =
  "`nexus model list`; https://fireworks.ai/models/fireworks/glm-5p3-flash";

/** Fireworks models, keyed by the full model id Guardrail sends. */
export const FIREWORKS_PRICES: Record<string, ModelPrice> = {
  "accounts/fireworks/routers/glm-5p3-flash-ultrafast": {
    label: "GLM 5.3 Flash Ultra-fast",
    input: 0.15,
    cached_input: 0.03,
    output: 0.5,
    source: "`nexus model list`",
  },
  "accounts/fireworks/models/glm-5p3-flash": {
    label: "GLM 5.3 Flash",
    input: 0.15,
    cached_input: 0.03,
    output: 0.5,
    source: GLM_SOURCE,
  },
};

/** The comparison model: the same tokens priced at Claude Opus 5.5 list prices. */
export const OPUS_5_5: ModelPrice = {
  label: "Claude Opus 5.5",
  input: 4,
  cached_input: null,
  output: 20,
  source: "https://platform.claude.com/docs/en/about-claude/pricing",
};

export type Usage = {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
};

/** One billed model call: who answered and what it used. */
export type BilledCall = Usage & { model: string };

export type CheckCost = Usage & {
  /** Fireworks cost in USD (cached tokens at the cached rate). */
  usd: number;
  compare: { label: string; usd: number };
};

export const ZERO_USAGE: Usage = { input_tokens: 0, cached_tokens: 0, output_tokens: 0 };

/** Price for a model id; short ids are matched by their last path segment. Unknown: null. */
export function priceFor(model: string): ModelPrice | null {
  if (FIREWORKS_PRICES[model]) return FIREWORKS_PRICES[model];
  const short = model.split("/").pop() ?? "";
  const hit = Object.entries(FIREWORKS_PRICES).find(([id]) => id.split("/").pop() === short);
  return hit ? hit[1] : null;
}

const M = 1_000_000;

/** USD for some usage at a price; cached tokens use the cached rate when there is one. */
export function usdFor(u: Usage, p: ModelPrice, opts: { useCachedRate: boolean }): number {
  const cached = Math.min(Math.max(u.cached_tokens, 0), u.input_tokens);
  const cachedRate = opts.useCachedRate && p.cached_input !== null ? p.cached_input : p.input;
  return ((u.input_tokens - cached) * p.input + cached * cachedRate + u.output_tokens * p.output) / M;
}

/**
 * Cost of a check from every billed call. Each call is priced at its own
 * model. Any unknown model: null (no cost and no comparison, never a guess).
 * The Opus figure prices the same token counts with every input token at the
 * normal input rate.
 */
export function costOfCalls(calls: BilledCall[]): CheckCost | null {
  let usd = 0;
  const total = { ...ZERO_USAGE };
  for (const c of calls) {
    const p = priceFor(c.model);
    if (!p) return null;
    usd += usdFor(c, p, { useCachedRate: true });
    total.input_tokens += c.input_tokens;
    total.cached_tokens += c.cached_tokens;
    total.output_tokens += c.output_tokens;
  }
  return { ...total, usd, compare: { label: OPUS_5_5.label, usd: usdFor(total, OPUS_5_5, { useCachedRate: false }) } };
}

/** A check that made no model call (blocked store, paused). */
export function zeroCost(): CheckCost {
  return { ...ZERO_USAGE, usd: 0, compare: { label: OPUS_5_5.label, usd: 0 } };
}

/**
 * How many times cheaper Fireworks is than Opus for the same tokens, with
 * every input token at the normal input rate on BOTH sides so caching never
 * inflates the figure. Null when there is nothing to compare.
 */
export function timesCheaper(calls: BilledCall[]): number | null {
  let fw = 0;
  const total = { ...ZERO_USAGE };
  for (const c of calls) {
    const p = priceFor(c.model);
    if (!p) return null;
    fw += usdFor(c, p, { useCachedRate: false });
    total.input_tokens += c.input_tokens;
    total.output_tokens += c.output_tokens;
  }
  const opus = usdFor(total, OPUS_5_5, { useCachedRate: false });
  return fw > 0 ? opus / fw : null;
}

/** "$0", "$0.0006", "$0.019", "$1.23": two significant figures below a dollar. */
export function formatUsd(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.000001) return "under $0.000001";
  if (usd >= 1000) return `$${Math.round(usd).toLocaleString("en-US")}`;
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  return `$${Number(usd.toPrecision(2))}`;
}
