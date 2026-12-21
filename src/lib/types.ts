import type { CheckCost } from "./pricing";
import { BAD_URL_MESSAGE, normaliseUrlInput } from "./url-input";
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
      /** Set when the fee is a percentage ("2% transaction fee"): never a dollar amount. */
      percent: z.number().nullable().optional().catch(null),
      quote: itemQuote,
    })
  ),
  other_catches: z.array(
    z.object({ name: z.string(), quote: itemQuote })
  ),
  /**
   * The amount actually charged at once when the page shows a per-month
   * figure for a term billed up front ("$95.88 billed annually"). Fields
   * below are optional so results saved before they existed still parse.
   */
  billed_upfront_total: evidenced(z.number()).optional().catch(undefined),
  /** Months the up-front charge covers ("billed every 15 months" = 15). */
  upfront_months: evidenced(z.number().int()).optional().catch(undefined),
  /** True when the price is metered ("billed per second", "per 1K tokens"), not a fixed charge. */
  usage_based: evidenced(z.boolean()).optional().catch(undefined),
  /** False when the trial says "no credit card required": it cannot convert to paid by itself. */
  trial_requires_card: evidenced(z.boolean()).optional().catch(undefined),
  /** Refund window or guarantee in the page's words, e.g. "14-day money-back guarantee". */
  refund_window: evidenced(z.string()).optional().catch(undefined),
  /**
   * The regular price after an intro term, when the page states it ("then
   * renews to monthly plan at $12.99/month"). Filled by code from verified
   * page text (normaliseExtraction), not by the model.
   */
  renewal_price: evidenced(z.number()).optional().catch(undefined),
  renewal_period: evidenced(BillingPeriod.catch("other")).optional().catch(undefined),
  /** Other plans or billing options on the page (up to 4), each with its own price. */
  plans: z
    .array(
      z.object({
        name: z.string(),
        price: z.number().nullable(),
        period: BillingPeriod.catch("other"),
        quote: itemQuote,
      })
    )
    .max(8)
    .optional()
    .catch(undefined),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

/** Most stores a blocked or trusted list may hold. */
export const MAX_STORES = 100;

/** A registrable domain as stored in a store list: lower-case, at least one dot, no scheme or path. */
export const StoreDomain = z
  .string()
  .min(3)
  .max(253)
  .regex(/^(?!-)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/, "must be a domain like example.com");

export const RulesSchema = z.object({
  monthly_budget_usd: z.number().positive(),
  allow_subscriptions: z.enum(["allow", "ask", "block"]),
  max_commitment_months: z.number().int().positive(),
  block_if_early_termination_fee: z.boolean(),
  max_added_fees_percent: z.number().min(0).max(100),
  require_trial_reminder: z.boolean(),
  /**
   * Spending controls (src/lib/controls.ts). All optional so rules files saved
   * before they existed keep loading; absent means off / empty.
   */
  /** Cap on this calendar month's confirmed purchases plus this one, in USD; null or absent = off. */
  monthly_total_usd: z.number().positive().max(1_000_000).nullable().optional(),
  /** Registrable domains ("adt.com") that are always blocked, subdomains included. */
  blocked_stores: z.array(StoreDomain).max(MAX_STORES).optional(),
  /** Registrable domains whose subscriptions get a note instead of "ask before subscribing". */
  trusted_stores: z.array(StoreDomain).max(MAX_STORES).optional(),
  /** While true, every agent (MCP) check is blocked without a model call. */
  agent_purchases_paused: z.boolean().optional(),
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
  /** True when a required cost has no amount on the page, so the total is at least this much. */
  first_year_is_minimum?: boolean;
  /**
   * True when the page doesn't say how long today's (lower) charge lasts, so
   * the larger regular charge is assumed to fall within the first year.
   */
  first_year_is_estimate?: boolean;
  /** A renewal that falls after the first year and so isn't in the total, e.g. "Renews at $59.99/year after the first year." */
  renewal_note?: string | null;
  /** Months paid for up front today (prepaid term), or null. */
  prepaid_months?: number | null;
  /** True when the page shows a per-month figure for an up-front term but not the amount actually charged. */
  upfront_charge_unknown?: boolean;
  /** True when the price is metered, so nothing fixed is due today. */
  usage_based?: boolean;
};

/** One way out of the purchase: a plain sentence and the page's own words, or null when the page is silent. */
export type ExitTerm = { text: string; quote: string } | null;

/** "How do I get out?": built by code from verified quotes only. */
export type ExitTerms = {
  refund: ExitTerm;
  cancel: ExitTerm;
  early_exit: ExitTerm;
};

/** A plan on the page, priced by code from a verified quote. */
export type PlanRow = {
  name: string;
  price: number;
  period: BillingPeriod;
  first_year: number;
  quote: string;
  cheapest: boolean;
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
  /** Model cost of this check from list prices; null when a model's price is unknown (optional for older servers). */
  cost?: CheckCost | null;
  url?: string;
  site?: string;
  intent?: string;
  trial_days?: number | null;
  /** True when the page text was trimmed to fit the model's input budget. */
  text_trimmed: boolean;
  /** Refund, cancellation and early-exit terms (optional for older servers). */
  exit?: ExitTerms;
  /** Plans side by side, when the page offers two or more with verified prices. */
  plans?: PlanRow[];
};

export const MAX_PAGE_TEXT_CHARS = 200_000;

export const CheckRequestSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(2048)
      .transform((v, ctx) => {
        const u = normaliseUrlInput(v);
        if (u === null) {
          ctx.addIssue({ code: "custom", message: BAD_URL_MESSAGE });
          return z.NEVER;
        }
        return u;
      })
      .optional(),
    pageText: z.string().trim().min(1).max(MAX_PAGE_TEXT_CHARS).optional(),
    intent: z.string().trim().max(500).optional(),
    max_price_usd: z.number().positive().optional(),
    source: CheckSource.optional(),
  })
  .refine((r) => r.url || r.pageText, {
    message: "Provide a page URL or paste the page text.",
  });
export type CheckRequest = z.infer<typeof CheckRequestSchema>;
