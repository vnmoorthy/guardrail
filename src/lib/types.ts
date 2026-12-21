import { z } from "zod";

/** A field extracted from the page: a value plus the verbatim quote that proves it. */
const evidenced = <T extends z.ZodTypeAny>(value: T) =>
  z.object({
    value: value.nullable(),
    quote: z.string().nullable(),
  });

/**
 * Quote of a list item. The model sometimes returns null for one item; that
 * must not fail the whole check, so it becomes "" (no evidence).
 */
const itemQuote = z
  .string()
  .nullish()
  .transform((q) => q ?? "");

export const BillingPeriod = z.enum([
  "one_time",
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "semiannual",
  "annual",
  "other",
]);
export type BillingPeriod = z.infer<typeof BillingPeriod>;

export const CancelMethod = z.enum([
  "self_serve",
  "email",
  "chat",
  "phone",
  "mail",
  "other",
]);
export type CancelMethod = z.infer<typeof CancelMethod>;

/** Structured terms extracted from a checkout/pricing page by the LLM. */
export const ExtractionSchema = z.object({
  /** ISO 4217 code of the prices on the page ("USD", "EUR"); null if the page doesn't say. */
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .optional()
    .catch(null),
  price_today: evidenced(z.number()),
  recurring_price: evidenced(z.number()),
  /** Unknown periods ("every 4 weeks", "daily") fall back to "other" rather than failing the check. */
  billing_period: evidenced(BillingPeriod.catch("other")),
  /** Plain-language description of the trial and when it converts, e.g. "7-day free trial, then $9.99/month". */
  trial_converts_on_or_after: evidenced(z.string()),
  /** Length of the free trial in days, if any. */
  trial_days: evidenced(z.number().int()),
  /** Minimum commitment in months (1 = none / monthly cancel). */
  commitment_months: evidenced(z.number().int()),
  /** Early termination / cancellation fee: a number (USD) or text like "50% of remaining dues". */
  early_termination_fee: evidenced(z.union([z.number(), z.string()])),
  cancel_method: evidenced(CancelMethod.catch("other")),
  auto_renew: evidenced(z.boolean()),
  pre_ticked_addons: z.array(
    z.object({
      name: z.string(),
      price_impact: z.string().nullable(),
      quote: itemQuote,
    })
  ),
  added_fees: z.array(
    z.object({
      name: z.string(),
      amount: z.number().nullable(),
      quote: itemQuote,
    })
  ),
  other_catches: z.array(
    z.object({ name: z.string(), quote: itemQuote })
  ),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

export const RulesSchema = z.object({
  monthly_budget_usd: z.number().positive(),
  allow_subscriptions: z.enum(["allow", "ask", "block"]),
  max_commitment_months: z.number().int().positive(),
  block_if_early_termination_fee: z.boolean(),
  max_added_fees_percent: z.number().min(0).max(100),
  require_trial_reminder: z.boolean(),
});
export type Rules = z.infer<typeof RulesSchema>;

export type Severity = "block" | "ask" | "info";

export type Reason = {
  rule: string;
  severity: Severity;
  message: string;
  evidence: string | null;
  /** Set when the model's quote for this reason could not be found on the page. */
  evidence_unverified?: true;
};

export type Decision = "ALLOW" | "ASK" | "BLOCK";

export const CheckSource = z.enum(["web", "extension", "mcp", "demo"]);
export type CheckSource = z.infer<typeof CheckSource>;

/** Money owed, derived deterministically from the extraction (never by the LLM). */
export type CostSummary = {
  /** ISO currency code of every amount below. */
  currency: string;
  due_today: number | null;
  recurring: number | null;
  billing_period: BillingPeriod | null;
  first_year_total: number | null;
  /**
   * How first_year_total was added up, for display on hover/tap, e.g.
   * "$599.00 today + 11 × $49.99". null when there is no total.
   */
  first_year_breakdown: string | null;
};

export type CheckResult = {
  /** Activity-log id of this check, used to record an "approve anyway" override. */
  id: string;
  decision: Decision;
  reasons: Reason[];
  extraction: Extraction;
  costs: CostSummary;
  /** Total wall-clock time for the check (fetch + LLM + rules). */
  latency_ms: number;
  /** Time spent in the LLM call alone. */
  llm_latency_ms: number;
  model: string;
  url?: string;
  site?: string;
  intent?: string;
  trial_days?: number | null;
  /** True when the page text was trimmed to fit the model's input budget. */
  text_trimmed: boolean;
};

export const MAX_PAGE_TEXT_CHARS = 200_000;

export const CheckRequestSchema = z
  .object({
    url: z.string().trim().url().max(2048).optional(),
    pageText: z.string().trim().min(1).max(MAX_PAGE_TEXT_CHARS).optional(),
    intent: z.string().trim().max(500).optional(),
    max_price_usd: z.number().positive().optional(),
    source: CheckSource.optional(),
  })
  .refine((r) => r.url || r.pageText, {
    message: "Provide a page URL or paste the page text.",
  });
export type CheckRequest = z.infer<typeof CheckRequestSchema>;
