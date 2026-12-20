import type { CostSummary, Decision, Extraction, Reason, Rules } from "./types";

/**
 * Deterministic rules engine. Plain TypeScript, no LLM: same extraction + same
 * rules always produce the same verdict. Every reason points at the verbatim
 * evidence quote the LLM extracted from the page.
 */
export function evaluate(
  ex: Extraction,
  rules: Rules,
  opts: { max_price_usd?: number } = {}
): { decision: Decision; reasons: Reason[] } {
  const reasons: Reason[] = [];
  const q = (f: { value: unknown; quote: string | null }) =>
    f.value !== null && f.value !== undefined ? f.quote : null;

  const isSubscription =
    ex.recurring_price.value !== null ||
    (ex.billing_period.value !== null && ex.billing_period.value !== "one_time");
  const period = ex.billing_period.value;
  const recurring = ex.recurring_price.value;
  const today = ex.price_today.value;

  // 1. Monthly budget
  const monthlyCost =
    recurring !== null
      ? period === "annual"
        ? recurring / 12
        : period === "semiannual"
          ? recurring / 6
          : period === "quarterly"
            ? recurring / 3
            : recurring
      : today ?? 0;
  if (monthlyCost > rules.monthly_budget_usd) {
    reasons.push({
      rule: "monthly_budget_usd",
      severity: "block",
      message:
        recurring !== null
          ? `Costs $${monthlyCost.toFixed(2)} a month — above your spending limit of $${rules.monthly_budget_usd} per purchase.`
          : `Costs $${monthlyCost.toFixed(2)} — above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
      evidence: q(ex.recurring_price) ?? q(ex.price_today),
    });
  }

  // 2. Subscriptions policy
  if (isSubscription) {
    const periodLabel = period && period !== "one_time" ? ` (${period} billing)` : "";
    if (rules.allow_subscriptions === "block") {
      reasons.push({
        rule: "allow_subscriptions",
        severity: "block",
        message: `This is a recurring subscription${periodLabel} and your rules block subscriptions.`,
        evidence: q(ex.recurring_price) ?? q(ex.billing_period),
      });
    } else if (rules.allow_subscriptions === "ask") {
      reasons.push({
        rule: "allow_subscriptions",
        severity: "ask",
        message: `This is a recurring subscription${periodLabel}${recurring !== null ? ` at $${recurring.toFixed(2)}` : ""} — your rules say to ask before subscribing.`,
        evidence: q(ex.recurring_price) ?? q(ex.billing_period),
      });
    }
  }

  // 3. Maximum commitment
  const months = ex.commitment_months.value;
  if (months !== null && months > rules.max_commitment_months) {
    reasons.push({
      rule: "max_commitment_months",
      severity: "block",
      message: `This locks you in for ${months} months; your maximum commitment is ${rules.max_commitment_months} month(s).`,
      evidence: q(ex.commitment_months),
    });
  }

  // 4. Early termination fee
  if (rules.block_if_early_termination_fee && ex.early_termination_fee.value !== null) {
    const fee = ex.early_termination_fee.value;
    reasons.push({
      rule: "block_if_early_termination_fee",
      severity: "block",
      message: `Cancelling early costs ${typeof fee === "number" ? `$${fee}` : fee}; your rules block any early-termination fee.`,
      evidence: q(ex.early_termination_fee),
    });
  }

  // 5. Added fees as % of headline price
  const feeTotal = ex.added_fees.reduce((sum, f) => sum + (f.amount ?? 0), 0);
  if (ex.added_fees.length > 0 && feeTotal > 0 && today && today > 0) {
    const pct = (feeTotal / today) * 100;
    if (pct > rules.max_added_fees_percent) {
      reasons.push({
        rule: "max_added_fees_percent",
        severity: "block",
        message: `Extra fees add $${feeTotal.toFixed(2)} (${pct.toFixed(1)}% on top of the headline price) — above your ${rules.max_added_fees_percent}% limit.`,
        evidence: ex.added_fees[0]?.quote ?? null,
      });
    } else {
      reasons.push({
        rule: "max_added_fees_percent",
        severity: "info",
        message: `Extra fees add $${feeTotal.toFixed(2)} (${pct.toFixed(1)}%) — within your ${rules.max_added_fees_percent}% limit, but note them.`,
        evidence: ex.added_fees[0]?.quote ?? null,
      });
    }
  }

  // 6. Free trial → ask + remind before it converts
  if (ex.trial_converts_on_or_after.value !== null) {
    reasons.push({
      rule: "require_trial_reminder",
      severity: rules.require_trial_reminder ? "ask" : "info",
      message: `Free trial converts to paid: ${ex.trial_converts_on_or_after.value}${rules.require_trial_reminder ? " — set a reminder before it ends." : ""}`,
      evidence: q(ex.trial_converts_on_or_after),
    });
  }

  // 7. Pre-ticked add-ons
  if (ex.pre_ticked_addons.length > 0) {
    reasons.push({
      rule: "pre_ticked_addons",
      severity: "ask",
      message: `Pre-selected add-on(s) at checkout: ${ex.pre_ticked_addons.map((a) => a.name + (a.price_impact ? ` (${a.price_impact})` : "")).join(", ")}. Untick them or confirm you want them.`,
      evidence: ex.pre_ticked_addons[0]?.quote ?? null,
    });
  }

  // 8. Caller's per-purchase price cap (MCP max_price_usd)
  if (opts.max_price_usd !== undefined && today !== null && today > opts.max_price_usd) {
    reasons.push({
      rule: "max_price_usd",
      severity: "block",
      message: `Price today $${today.toFixed(2)} is above the $${opts.max_price_usd} cap you set for this purchase.`,
      evidence: q(ex.price_today),
    });
  }

  // 9. Phone-only / mail-only cancellation
  if (ex.cancel_method.value === "phone" || ex.cancel_method.value === "mail") {
    reasons.push({
      rule: "cancel_method",
      severity: "ask",
      message: `The page only mentions cancelling by ${ex.cancel_method.value === "phone" ? "phone" : "postal mail"} — make sure you can cancel easily before you buy.`,
      evidence: q(ex.cancel_method),
    });
  }

  // 10. Nothing to check against: never ALLOW a page whose price we couldn't find.
  if (today === null && recurring === null) {
    reasons.push({
      rule: "price_found",
      severity: "ask",
      message:
        "Guardrail couldn't find a price on this page. Check the total yourself, or run the check on the checkout page.",
      evidence: null,
    });
  }

  // Informational: other catches (never change the verdict)
  for (const c of ex.other_catches) {
    reasons.push({
      rule: "other_catches",
      severity: "info",
      message: c.name,
      evidence: c.quote || null,
    });
  }

  const decision: Decision = reasons.some((r) => r.severity === "block")
    ? "BLOCK"
    : reasons.some((r) => r.severity === "ask")
      ? "ASK"
      : "ALLOW";
  return { decision, reasons };
}

const PERIODS_PER_YEAR: Partial<Record<string, number>> = {
  monthly: 12,
  quarterly: 4,
  semiannual: 2,
  annual: 1,
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What the purchase costs, computed from the extracted numbers (never by the
 * LLM): due today, the recurring charge, and an estimated first-year total
 * that accounts for a free trial delaying the first recurring charge.
 */
export function computeCosts(ex: Extraction): CostSummary {
  const today = ex.price_today.value;
  const recurring = ex.recurring_price.value;
  const period = ex.billing_period.value;
  const fees = ex.added_fees.reduce((sum, f) => sum + (f.amount ?? 0), 0);
  const perYear = period ? PERIODS_PER_YEAR[period] : undefined;

  let firstYear: number | null = null;
  if (recurring !== null && perYear) {
    const trialDays = ex.trial_days.value ?? 0;
    const inTrial = trialDays > 0 || today === 0;
    if (inTrial) {
      // Charges fall on trialDays + k·period. A 2-day tolerance absorbs
      // calendar-month rounding (a "30-day" trial is one month, not 0.99).
      const periodDays = 365 / perYear;
      const payments =
        trialDays >= 363 ? 0 : Math.floor((363 - trialDays) / periodDays) + 1;
      firstYear = (today ?? 0) + recurring * payments;
    } else {
      // Today's charge is the first period (possibly at an intro price).
      firstYear = (today ?? recurring) + recurring * (perYear - 1);
    }
  } else if (today !== null) {
    firstYear = today;
  }
  if (firstYear !== null) firstYear = round2(firstYear + fees);

  return {
    due_today: today,
    recurring,
    billing_period: period,
    first_year_total: firstYear,
  };
}
