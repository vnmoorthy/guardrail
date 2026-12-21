import type { BillingPeriod, CheckResult, Reason, Rules } from "@/lib/types";

/** Where each rule lives on the Rules page. */
export const RULE_ANCHOR: Record<string, string> = {
  monthly_budget_usd: "rule-budget",
  monthly_total_usd: "rule-month-total-label",
  allow_subscriptions: "rule-subscriptions",
  max_commitment_months: "rule-commitment",
  block_if_early_termination_fee: "rule-etf",
  max_added_fees_percent: "rule-fees",
  require_trial_reminder: "rule-trial",
  blocked_stores: "blocked-stores-label",
  agent_purchases_paused: "pause-agents",
};

export type RuleLimit = { limit: string; page: string | null; href: string };

const usd = (n: number) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });

const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

const PERIOD_WORDS: Partial<Record<BillingPeriod, string>> = {
  weekly: "a week",
  biweekly: "every 2 weeks",
  monthly: "a month",
  quarterly: "a quarter",
  semiannual: "every 6 months",
  annual: "a year",
};

/** "$49.99 a month", "$599.00" — the price as words, for "… on the page." */
export function priceWords(amount: string, period: BillingPeriod | null): string {
  const w = period ? PERIOD_WORDS[period] : undefined;
  return w ? `${amount} ${w}` : amount;
}

/**
 * "Your limit $100 · This page $599" for a failed rule, from the user's saved
 * rules and the check itself. Returns null for reasons that aren't a rule the
 * user set (price not found, currency, …).
 */
export function ruleLimit(reason: Reason, result: CheckResult, rules: Rules | null): RuleLimit | null {
  const anchor = RULE_ANCHOR[reason.rule];
  if (!anchor || !rules || reason.severity === "info") return null;
  const href = `/rules#${anchor}`;
  const ex = result.extraction;
  switch (reason.rule) {
    case "monthly_budget_usd": {
      // The engine's message names the amount it compared ("Charges $599.00 today", "Costs $120.00 a month").
      const m = reason.message.match(/(\$[\d,]+(?:\.\d+)?)( today| a month)?/);
      return { limit: usd(rules.monthly_budget_usd), page: m ? `${m[1]}${m[2] ?? ""}` : null, href };
    }
    case "monthly_total_usd":
      return rules.monthly_total_usd
        ? { limit: `${usd(rules.monthly_total_usd)} a month`, page: null, href }
        : null;
    case "allow_subscriptions":
      return {
        limit: rules.allow_subscriptions === "block" ? "No subscriptions" : "Ask before subscribing",
        page: result.costs.recurring !== null ? "Renews automatically" : "Subscription",
        href,
      };
    case "max_commitment_months": {
      const c = ex.commitment_months.value;
      return { limit: `Up to ${months(rules.max_commitment_months)}`, page: c ? months(c) : null, href };
    }
    case "block_if_early_termination_fee": {
      const f = ex.early_termination_fee.value;
      return {
        limit: "No cancellation fee",
        page: f === null ? "Has a cancellation fee" : typeof f === "number" ? `${usd(f)} fee` : "Has a cancellation fee",
        href,
      };
    }
    case "max_added_fees_percent":
      return { limit: `Fees up to ${rules.max_added_fees_percent}%`, page: null, href };
    case "require_trial_reminder": {
      const d = result.trial_days ?? ex.trial_days.value;
      return { limit: "Remind me before trials end", page: d ? `${d}-day trial` : "Free trial", href };
    }
    case "blocked_stores":
      return { limit: "Blocked store", page: result.site ?? null, href };
    case "agent_purchases_paused":
      return { limit: "Agent buying paused", page: null, href };
    default:
      return null;
  }
}
