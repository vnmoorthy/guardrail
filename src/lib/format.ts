import type { BillingPeriod, CheckResult, Decision, Severity } from "./types";

/** "$1,234.50" — always two decimals; other currencies show their code ("EUR 149.00"), never "$". */
export function money(n: number | null | undefined, currency = "USD"): string {
  if (n === null || n === undefined) return "—";
  try {
    return n
      .toLocaleString("en-US", {
        style: "currency",
        currency,
        currencyDisplay: currency === "USD" ? "symbol" : "code",
      })
      .replace(/\u00a0/g, " "); // let "EUR 1,788.00" wrap after the code, not inside the number
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

const PERIOD: Record<BillingPeriod, string> = {
  one_time: "one-time",
  weekly: "wk",
  biweekly: "2 wk",
  monthly: "mo",
  quarterly: "qtr",
  semiannual: "6 mo",
  annual: "yr",
  other: "period",
};

export function perPeriod(period: BillingPeriod | null): string {
  return period && period !== "one_time" ? `/${PERIOD[period]}` : "";
}

export const DECISION_LABEL: Record<Decision, string> = {
  ALLOW: "Allow",
  ASK: "Ask me",
  BLOCK: "Block",
};

export const DECISION_HEADLINE: Record<Decision, string> = {
  ALLOW: "Cleared by your rules",
  ASK: "Worth a second look before you pay",
  BLOCK: "Blocked by your rules",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  block: "Blocks",
  ask: "Ask",
  info: "Note",
};

/** Plain-language names for the rule that produced a reason. */
export const RULE_LABEL: Record<string, string> = {
  monthly_budget_usd: "Spending limit",
  allow_subscriptions: "Subscriptions",
  max_commitment_months: "Max commitment",
  block_if_early_termination_fee: "Early-termination fee",
  max_added_fees_percent: "Added fees",
  require_trial_reminder: "Free trial",
  pre_ticked_addons: "Pre-selected add-ons",
  max_price_usd: "Price cap",
  cancel_method: "Cancellation",
  price_found: "Price",
  currency: "Currency",
  page_instructions: "Hidden instructions",
  evidence: "Evidence",
  other_catches: "Fine print",
};

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

/** Short model name for display: "accounts/fireworks/routers/x" → "x". */
export function modelName(id: string): string {
  return id.split("/").pop() ?? id;
}

/** Plain-text summary for the clipboard (also readable in chat or email). */
export function summarise(r: CheckResult): string {
  const c = r.costs;
  const lines = [
    `Guardrail: ${DECISION_LABEL[r.decision].toUpperCase()}${r.site ? ` — ${r.site}` : ""}`,
    r.intent ? `Intent: ${r.intent}` : "",
    `Due today: ${money(c.due_today, c.currency)} · Recurring: ${c.recurring === null ? "—" : money(c.recurring, c.currency) + perPeriod(c.billing_period)} · First-year total (estimate): ${money(c.first_year_total, c.currency)}`,
    "",
    ...r.reasons.map(
      (x) =>
        `- [${SEVERITY_LABEL[x.severity]}] ${x.message}${x.evidence ? `\n  On the page: "${x.evidence}"` : ""}`
    ),
    r.reasons.length === 0 ? "No catches found." : "",
    "",
    `Checked in ${seconds(r.latency_ms)} with ${modelName(r.model)}. Guidance only, not financial or legal advice.`,
  ];
  return lines.filter((l, i, a) => l !== "" || (a[i - 1] ?? "") !== "").join("\n").trim();
}
