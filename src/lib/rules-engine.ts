import type { BillingPeriod, CostSummary, Decision, ExitTerms, Extraction, PlanRow, Reason, Rules } from "./types";
import { isPerSeat, isRequiredPurchaseQuote } from "./evidence";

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
  const currency = currencyOf(ex);
  const isUsd = currency === "USD";
  const fmt = (n: number) => formatAmount(n, currency);

  // 0. Prices in another currency can't be compared with limits set in dollars.
  if (!isUsd) {
    reasons.push({
      rule: "currency",
      severity: "ask",
      message: `Priced in ${currency}; your limits are in US dollars, so Guardrail can't compare the price with your spending limit. Check the converted amount yourself.`,
      evidence: q(ex.price_today) ?? q(ex.recurring_price),
    });
  }

  // 1. Spending limit: what a period costs, and what is charged today. A
  // prepaid term is judged by the amount charged today, not a monthly share.
  const prepaid = prepaidMonths(ex);
  const upfrontUnknown = isUpfrontChargeUnknown(ex);
  // A per-month figure for a term billed up front with no total shown is
  // still judged per month: the real charge is at least that much.
  const monthlyCost = recurring !== null && (prepaid === null || upfrontUnknown) ? toMonthly(recurring, period) : null;
  if (isUsd) {
    const overMonthly = monthlyCost !== null && monthlyCost > rules.monthly_budget_usd;
    if (overMonthly) {
      reasons.push({
        rule: "monthly_budget_usd",
        severity: "block",
        message: upfrontUnknown
          ? `Shown as ${fmt(monthlyCost)} a month but billed for ${plural(prepaid ?? 12, "month")} up front — already above your spending limit of $${rules.monthly_budget_usd} per purchase.`
          : `Costs ${fmt(monthlyCost)} a month — above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
        evidence: q(ex.recurring_price) ?? q(ex.price_today),
      });
    }
    const estUpfront = estimatedUpfront(ex);
    if (!overMonthly && estUpfront !== null && estUpfront > rules.monthly_budget_usd) {
      reasons.push({
        rule: "monthly_budget_usd",
        severity: "block",
        message: `Shown as ${fmt(recurring ?? 0)} a month${isPerSeat(ex.recurring_price.quote) ? " per user" : ""} but billed for ${plural(prepaid ?? 12, "month")} up front — about ${fmt(estUpfront)} at once (an estimate; the page doesn't print the total), above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
        evidence: q(ex.recurring_price) ?? q(ex.billing_period),
      });
    }
    const chargedNow = prepaid !== null && !upfrontUnknown ? (today ?? recurring) : today;
    // An intro price today hides the real charge: judge the larger of today's
    // charge and the next regular charge of a prepaid term.
    // A prepaid year at a promo price ("$29.99 first yr") is judged by today's
    // charge; its renewal is a year away and shown as a note below.
    const intro = introPrice(ex);
    const yearAway = (annualIntro(ex)?.termMonths ?? 0) >= 12;
    const nextCharge = intro && prepaid !== null && !upfrontUnknown && !yearAway ? intro.regular : null;
    // Nothing charged today (a free trial): judge the first real charge, the
    // full prepaid term when it is billed up front.
    const inTrial =
      today === 0 ||
      (today === null && ((ex.trial_days.value ?? 0) > 0 || ex.trial_converts_on_or_after.value !== null));
    const afterTrial = !intro && prepaid !== null && !upfrontUnknown && recurring !== null && inTrial ? recurring : null;
    if (afterTrial !== null && afterTrial > rules.monthly_budget_usd && !overMonthly) {
      reasons.push({
        rule: "monthly_budget_usd",
        severity: "block",
        message: `${today === 0 ? `Charges ${fmt(0)} today, then` : "Charges"} ${fmt(afterTrial)}${periodWords(period)} — above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
        evidence: q(ex.recurring_price) ?? q(ex.price_today),
      });
    } else if (nextCharge !== null && nextCharge > rules.monthly_budget_usd && !overMonthly) {
      reasons.push({
        rule: "monthly_budget_usd",
        severity: "block",
        message: `Charges ${fmt(intro!.today)} today, then ${fmt(nextCharge)}${periodWords(period)} — above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
        evidence: q(ex.recurring_price) ?? q(ex.price_today),
      });
    } else if (
      chargedNow !== null &&
      chargedNow > rules.monthly_budget_usd &&
      !(overMonthly && monthlyCost !== null && chargedNow <= monthlyCost + 0.005)
    ) {
      reasons.push({
        rule: "monthly_budget_usd",
        severity: "block",
        message:
          prepaid !== null
            ? `Charges ${fmt(chargedNow)} today for ${plural(prepaid, "month")} up front — above your spending limit of $${rules.monthly_budget_usd} per purchase.`
            : recurring !== null
              ? `Charges ${fmt(chargedNow)} today — above your spending limit of $${rules.monthly_budget_usd} per purchase.`
              : `Costs ${fmt(chargedNow)} — above your spending limit of $${rules.monthly_budget_usd} per purchase.`,
        evidence: q(ex.price_today) ?? q(ex.recurring_price),
      });
    }
  }
  if (prepaid !== null) {
    reasons.push(
      upfrontUnknown
        ? {
            rule: "prepaid",
            severity: "ask",
            message: `The page shows ${recurring !== null ? `${fmt(recurring)} a month` : "a monthly price"} but bills ${plural(prepaid, "month")} up front, and doesn't show the amount charged. Check the total at checkout.`,
            evidence: q(ex.upfront_months ?? { value: null, quote: null }) ?? q(ex.recurring_price),
          }
        : {
            rule: "prepaid",
            severity: "info",
            message: `You pay for ${plural(prepaid, "month")} up front. That is paid in advance, not a contract to keep paying.`,
            evidence: q(ex.recurring_price) ?? q(ex.billing_period),
          }
    );
  }

  // 1a. Intro price: always show what it renews at.
  const introNote = introPrice(ex);
  const annual = annualIntro(ex);
  if (annual && annual.termMonths !== null && annual.termMonths >= 12) {
    const over = isUsd && annual.regular > rules.monthly_budget_usd;
    reasons.push({
      rule: "intro_price",
      severity: "info",
      message: `Intro price: ${fmt(annual.today)} for the first year. Renews at ${fmt(annual.regular)}/year after the first year${
        over ? `, above your spending limit of $${rules.monthly_budget_usd} per purchase. Cancel or re-check before it renews` : ""
      }.`,
      evidence: ex.renewal_price?.quote ?? q(ex.recurring_price) ?? q(ex.price_today),
    });
  } else if (introNote) {
    reasons.push({
      rule: "intro_price",
      severity: "info",
      message: `Intro price: ${fmt(introNote.today)} today, then ${fmt(introNote.regular)}${periodWords(period)}.`,
      evidence: q(ex.recurring_price) ?? q(ex.price_today),
    });
  }

  // 1b. Metered prices: nothing fixed is due today.
  const usage = ex.usage_based?.value === true;
  if (usage) {
    reasons.push({
      rule: "usage_based",
      severity: "ask",
      message: "Priced by usage: nothing fixed is due today, and the bill depends on how much you use. Set a usage cap with the seller if you can.",
      evidence: ex.usage_based?.quote ?? null,
    });
  }

  // 2. Subscriptions policy
  if (isSubscription) {
    const periodLabel = period && period !== "one_time" && period !== "other" ? ` (${period} billing)` : "";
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
        message: `This is a recurring subscription${periodLabel}${recurring !== null ? ` at ${fmt(recurring)}` : ""} — your rules say to ask before subscribing.`,
        evidence: q(ex.recurring_price) ?? q(ex.billing_period),
      });
    }
  }

  // 3. Maximum commitment: only a contract with payments still to make after
  // today, or with a cost to leave early, locks you in. A prepaid term doesn't.
  const months = ex.commitment_months.value;
  const lockIn = lockInMonths(ex);
  if (lockIn !== null && lockIn > rules.max_commitment_months) {
    reasons.push({
      rule: "max_commitment_months",
      severity: "block",
      message: `This locks you in for ${plural(lockIn, "month")}; your maximum commitment is ${plural(rules.max_commitment_months, "month")}.`,
      evidence: q(ex.commitment_months),
    });
  }
  void months;

  // 4. Early termination fee
  if (rules.block_if_early_termination_fee && ex.early_termination_fee.value !== null) {
    const fee = describeFee(ex.early_termination_fee.value, fmt);
    reasons.push({
      rule: "block_if_early_termination_fee",
      severity: "block",
      // A sentence ("Early cancel fees apply; ...") is not an amount: say so
      // plainly and let the evidence quote carry the details.
      message:
        fee !== null
          ? `Cancelling early costs ${fee}; your rules block early-cancellation fees.`
          : "This plan has an early-cancellation fee; your rules block those.",
      evidence: q(ex.early_termination_fee),
    });
  }

  // 5. Added fees as % of headline price
  // Percentage fees count too ("25% booking fee"); a percentage of the user's
  // own sales ("2% online store transaction fee") is a note, not a checkout fee.
  const feeTotal = addedFeesTotal(ex);
  const pctFees = checkoutPercentFees(ex);
  const pctSum = pctFees.reduce((sum, f) => sum + (f.percent ?? 0), 0);
  const headline = today !== null ? (feesIncludedInToday(ex) ? today - feeTotal : today) : null;
  if (ex.added_fees.length > 0 && (feeTotal > 0 || pctSum > 0) && ((headline !== null && headline > 0) || feeTotal === 0)) {
    const pct = (headline && headline > 0 ? (feeTotal / headline) * 100 : 0) + pctSum;
    const estimate = feeTotal + (headline && headline > 0 ? (headline * pctSum) / 100 : 0);
    const what =
      pctSum > 0 && feeTotal === 0
        ? headline && headline > 0
          ? `about ${fmt(estimate)} (${fmtPct(pct)}% of the price)`
          : `${fmtPct(pct)}% of the price`
        : `${pctSum > 0 ? "about " : ""}${fmt(estimate)} (${fmtPct(pct)}%${pctSum > 0 ? "" : " on top of the headline price"})`;
    const evidence = (pctFees[0] ?? ex.added_fees.find((f) => (f.amount ?? 0) > 0) ?? ex.added_fees[0])?.quote || null;
    if (pct > rules.max_added_fees_percent) {
      reasons.push({
        rule: "max_added_fees_percent",
        severity: "block",
        message: `Extra fees add ${what} — above your ${rules.max_added_fees_percent}% limit.`,
        evidence,
      });
    } else {
      reasons.push({
        rule: "max_added_fees_percent",
        severity: "info",
        message: `Extra fees add ${what} — within your ${rules.max_added_fees_percent}% limit, but note them.`,
        evidence,
      });
    }
  }
  for (const f of ex.added_fees.filter((f) => f.amount === null && f.percent != null && isSellerSideFee(f))) {
    reasons.push({
      rule: "max_added_fees_percent",
      severity: "info",
      message: `${f.name.trim() || "A fee"}: ${fmtPct(f.percent!)}% of your own sales, not a checkout fee.`,
      evidence: f.quote || null,
    });
  }

  // 6. Free trial → ask + remind before it converts. A trial that takes no
  // card can't turn into a paid plan by itself.
  if (ex.trial_converts_on_or_after.value !== null && ex.trial_requires_card?.value === false) {
    reasons.push({
      rule: "require_trial_reminder",
      severity: "info",
      message: "Free trial with no credit card required: it can't turn into a paid plan by itself.",
      evidence: ex.trial_requires_card?.quote ?? q(ex.trial_converts_on_or_after),
    });
  } else if (ex.trial_converts_on_or_after.value !== null) {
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
      message: `${ex.pre_ticked_addons.length === 1 ? "An add-on is" : `${ex.pre_ticked_addons.length} add-ons are`} pre-selected at checkout: ${ex.pre_ticked_addons.map((a) => a.name + (a.price_impact ? ` (${a.price_impact})` : "")).join(", ")}. Untick ${ex.pre_ticked_addons.length === 1 ? "it" : "them"} or confirm you want ${ex.pre_ticked_addons.length === 1 ? "it" : "them"}.`,
      evidence: ex.pre_ticked_addons[0]?.quote || null,
    });
  }

  // 8. Caller's per-purchase price cap (MCP max_price_usd)
  // With no price today, the recurring charge is what the cap must hold.
  const capped = today ?? (usage ? null : recurring);
  if (isUsd && opts.max_price_usd !== undefined && capped !== null && capped > opts.max_price_usd) {
    reasons.push({
      rule: "max_price_usd",
      severity: "block",
      message:
        today !== null
          ? `Price today ${fmt(today)} is above the $${opts.max_price_usd} cap you set for this purchase.`
          : `Charges ${fmt(capped)}${periodWords(period)} — above the $${opts.max_price_usd} cap you set for this purchase.`,
      evidence: today !== null ? q(ex.price_today) : q(ex.recurring_price),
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
  if (today === null && recurring === null && !usage) {
    reasons.push({
      rule: "price_found",
      severity: "ask",
      message: NO_PRICE_MESSAGE,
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

/** Shown when no price was found; checkers use it to offer the paste box. */
export const NO_PRICE_MESSAGE =
  "Guardrail couldn't find a price on this page. The page may load its prices with JavaScript, which Guardrail doesn't run: paste the pricing text, use the Chrome extension on the page, or check the total yourself.";

const MONTHS_PER_PERIOD: Partial<Record<string, number>> = { quarterly: 3, semiannual: 6, annual: 12 };

/**
 * Months paid for in advance by one charge, or null when this isn't a
 * prepaid term. A cost to leave early makes it a contract, not prepayment.
 */
export function prepaidMonths(ex: Extraction): number | null {
  if (ex.usage_based?.value === true) return null;
  if (ex.early_termination_fee.value !== null) return null;
  const period = ex.billing_period.value;
  const upfront = ex.upfront_months?.value ?? null;
  if (upfront !== null && upfront > 1 && (period === "monthly" || period === "other" || (period && MONTHS_PER_PERIOD[period]))) {
    return upfront;
  }
  return period ? (MONTHS_PER_PERIOD[period] ?? null) : null;
}

/** The up-front charge worked out as the monthly price times the months billed (an estimate). */
export function estimatedUpfront(ex: Extraction): number | null {
  if (!isUpfrontChargeUnknown(ex)) return null;
  const per = ex.recurring_price.value;
  const months = prepaidMonths(ex);
  return per !== null && per > 0 && months !== null ? round2(per * months) : null;
}

/** A per-month figure shown for a term billed up front, with the real charge missing. */
export function isUpfrontChargeUnknown(ex: Extraction): boolean {
  const upfront = ex.upfront_months?.value ?? null;
  return ex.billing_period.value === "monthly" && upfront !== null && upfront > 1 && prepaidMonths(ex) !== null;
}

/**
 * Months the buyer is bound to keep paying: the stated commitment when there
 * is an early-exit cost or when it runs past what today's charge covers.
 */
export function lockInMonths(ex: Extraction): number | null {
  const months = ex.commitment_months.value;
  if (months === null) return null;
  if (ex.early_termination_fee.value !== null) return months;
  const covered = prepaidMonths(ex) ?? 1;
  return months > covered ? months : null;
}

const PERIODS_PER_YEAR: Partial<Record<string, number>> = {
  weekly: 52,
  biweekly: 26,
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
  const usage = ex.usage_based?.value === true;
  const today = usage ? null : ex.price_today.value;
  const recurring = usage ? null : ex.recurring_price.value;
  const period = usage ? null : ex.billing_period.value;
  const currency = currencyOf(ex);
  const prepaid = prepaidMonths(ex);
  const upfrontUnknown = isUpfrontChargeUnknown(ex);
  const base = {
    currency,
    due_today: today,
    recurring,
    billing_period: period,
    prepaid_months: prepaid,
    usage_based: usage,
  };
  if (usage || upfrontUnknown) {
    // A per-month price billed up front with no total shown: estimate the
    // up-front charge as the monthly price times the months billed.
    const est = upfrontUnknown ? estimatedUpfront(ex) : null;
    const seat = isPerSeat(ex.recurring_price.quote) || isPerSeat(ex.billing_period.quote) ? " per user" : "";
    return {
      ...base,
      due_today: upfrontUnknown && today !== null && recurring !== null && near(today, recurring) ? null : today,
      first_year_total: est,
      first_year_breakdown:
        est !== null && recurring !== null && prepaid !== null
          ? `${prepaid} × ${formatAmount(recurring, currency)}${seat}, billed up front (estimate: the page doesn't print the total)`
          : null,
      first_year_is_estimate: est !== null,
      upfront_charge_unknown: upfrontUnknown,
      first_year_is_minimum: false,
    };
  }
  // Fees already inside a quoted "total due today" must not be counted twice.
  // Percentage fees depend on sales, so they are never added as dollars.
  const included = feesIncludedInToday(ex);
  const pctFees = included ? [] : checkoutPercentFees(ex);
  const pctFeeAmount = today !== null && today > 0 ? round2(pctFees.reduce((sum, f) => sum + (today * (f.percent ?? 0)) / 100, 0)) : 0;
  const fees = (included ? 0 : addedFeesTotal(ex)) + pctFeeAmount;
  const unpriced = ex.added_fees.filter((f) => f.amount === null && (f.percent ?? null) === null);
  const perYear = period ? PERIODS_PER_YEAR[period] : undefined;

  const fmt = (n: number) => formatAmount(n, currency);
  let firstYear: number | null = null;
  let renewalMissing = false;
  let estimate = false;
  let renewalNote: string | null = null;
  const parts: string[] = [];
  const trialDays = ex.trial_days.value ?? 0;
  const noCardTrial =
    ex.trial_requires_card?.value === false && ex.trial_converts_on_or_after.value !== null && (today ?? 0) === 0;
  if (noCardTrial) {
    firstYear = 0;
    parts.push(`${fmt(0)}: no card is taken, so the trial can't convert by itself`);
  } else if (shortTerm(ex, today, recurring, prepaid)) {
    // An intro term shorter than a year ("Cost for 6 months: $71.94"): use the
    // stated renewal price, else count only the term and call it a minimum.
    const term = prepaid as number;
    const charge = (today ?? recurring) as number;
    firstYear = charge;
    parts.push(`${fmt(charge)} for ${plural(term, "month")}`);
    const renewal = ex.renewal_price?.value ?? null;
    const renewalPerYear = ex.renewal_period?.value ? PERIODS_PER_YEAR[ex.renewal_period.value] : undefined;
    if (renewal !== null && renewalPerYear) {
      const n = Math.ceil(((12 - term) * renewalPerYear) / 12 - 1e-9);
      firstYear += renewal * n;
      if (n > 0) parts.push(`${n} × ${fmt(renewal)} after renewal`);
    } else {
      renewalMissing = true;
      parts.push("renewal price not shown");
    }
  } else if (recurring !== null && perYear) {
    // A trial delays the first charge only when nothing is charged today.
    const inTrial = today === 0 || (today === null && trialDays > 0);
    if (inTrial) {
      // Charges fall on trialDays + k·period. A 2-day tolerance absorbs
      // calendar-month rounding (a "30-day" trial is one month, not 0.99).
      const periodDays = 365 / perYear;
      const payments =
        trialDays >= 363 ? 0 : Math.floor((363 - trialDays) / periodDays) + 1;
      firstYear = (today ?? 0) + recurring * payments;
      const after = trialDays > 0 ? ` after a ${trialDays}-day free trial` : "";
      parts.push(payments > 0 ? `${payments} × ${fmt(recurring)}${after}` : `${fmt(0)} during the free trial`);
    } else if (requiredPurchaseToday(ex) !== null) {
      // Today's charge buys equipment or installation: it doesn't replace a period.
      firstYear = (today as number) + recurring * perYear;
      parts.push(`${fmt(today as number)} required purchase today`, perYear === 1 ? fmt(recurring) : `${perYear} × ${fmt(recurring)}`);
    } else {
      // Today's charge is the first period (possibly at an intro price).
      firstYear = (today ?? recurring) + recurring * (perYear - 1);
      if (today === null || Math.abs(today - recurring) < 0.005) {
        parts.push(perYear === 1 ? fmt(recurring) : `${perYear} × ${fmt(recurring)}`);
      } else {
        parts.push(`${fmt(today)} today`);
        if (perYear > 1) parts.push(`${perYear - 1} × ${fmt(recurring)}`);
      }
      // An annual charge today at a lower price than what follows: the higher
      // charge counts only if it falls within the first 12 months.
      const later = annualIntro(ex);
      if (later) {
        if (later.termMonths !== null && later.termMonths >= 12) {
          firstYear = later.today;
          parts.length = 0;
          parts.push(`${fmt(later.today)} for the first year`);
          renewalNote = `Renews at ${fmt(later.regular)}/year after the first year.`;
        } else {
          // "$1 today, then $2,400 per year": the regular charge comes within the year.
          firstYear = later.today + later.regular;
          parts.length = 0;
          parts.push(`${fmt(later.today)} today`, `${fmt(later.regular)} at renewal`);
          if (later.termMonths === null) estimate = true;
        }
      }
    }
  } else if (today !== null) {
    firstYear = today;
    parts.push(prepaid !== null && prepaid > 12 ? `${fmt(today)} for ${plural(prepaid, "month")}` : fmt(today));
  } else if (recurring !== null && prepaid !== null) {
    firstYear = recurring;
    parts.push(`${fmt(recurring)} for ${plural(prepaid, "month")}`);
  }
  if (firstYear !== null) {
    firstYear = round2(firstYear + fees);
    if (fees - pctFeeAmount > 0) {
      const named = ex.added_fees.filter((f) => (f.amount ?? 0) > 0);
      const dollars = round2(fees - pctFeeAmount);
      parts.push(
        named.length === 1 ? `${fmt(dollars)} ${named[0].name.trim().toLowerCase() || "fees"}` : `${fmt(dollars)} fees`
      );
    }
    for (const f of pctFees) {
      if (today !== null && today > 0) {
        parts.push(`about ${fmt(round2((today * (f.percent ?? 0)) / 100))} ${f.name.trim().toLowerCase() || "fee"} (${fmtPct(f.percent ?? 0)}%)`);
      }
    }
    for (const f of unpriced) parts.push(`${f.name.trim().toLowerCase() || "a required cost"} (amount not shown)`);
    if (estimate) parts.push("estimate: the page doesn't say how long today's price lasts");
  }

  return {
    ...base,
    first_year_total: firstYear,
    first_year_breakdown: firstYear !== null && parts.length > 0 ? parts.join(" + ") : null,
    first_year_is_minimum: firstYear !== null && (unpriced.length > 0 || renewalMissing),
    first_year_is_estimate: firstYear !== null && estimate,
    renewal_note: firstYear !== null ? renewalNote : null,
    upfront_charge_unknown: false,
  };
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, b * 0.005);

/**
 * A required one-time purchase charged today on top of a recurring plan
 * ("Req. min $599 pro installed system purchase"), or null.
 */
export function requiredPurchaseToday(ex: Extraction): number | null {
  const today = ex.price_today.value;
  const recurring = ex.recurring_price.value;
  if (today === null || today <= 0 || recurring === null || near(today, recurring)) return null;
  if (ex.usage_based?.value === true || ex.billing_period.value === null || ex.billing_period.value === "one_time") return null;
  return isRequiredPurchaseQuote(ex.price_today.quote) ? today : null;
}

const fmtPct = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** " per year", " per month"… for a billing period ("" when unknown). */
function periodWords(period: BillingPeriod | null): string {
  const w: Partial<Record<BillingPeriod, string>> = {
    weekly: " per week", biweekly: " every 2 weeks", monthly: " per month", quarterly: " per quarter",
    semiannual: " every 6 months", annual: " per year",
  };
  return period ? (w[period] ?? "") : "";
}

/** Today's charge is an intro price below the regular recurring charge. */
export function introPrice(ex: Extraction): { today: number; regular: number } | null {
  const today = ex.price_today.value;
  const regular = ex.recurring_price.value;
  if (ex.usage_based?.value === true || today === null || regular === null) return null;
  if (ex.trial_converts_on_or_after.value !== null && today === 0) return null;
  return today > 0 && today < regular - 0.005 ? { today, regular } : null;
}

/**
 * An annual plan charged today at a lower price than the charge that follows
 * (the regular recurring price, or a stated renewal price), with how many
 * months today's charge covers: >= 12 means the higher charge is a year away;
 * null means the page doesn't say.
 */
export function annualIntro(ex: Extraction): { today: number; regular: number; termMonths: number | null } | null {
  if (ex.usage_based?.value === true || ex.billing_period.value !== "annual") return null;
  const today = ex.price_today.value;
  if (today === null || today <= 0) return null;
  const renewal = ex.renewal_price?.value ?? null;
  const renewalAnnual = renewal !== null && (ex.renewal_period?.value ?? "annual") === "annual";
  const regular =
    renewalAnnual && renewal! > today + 0.005
      ? renewal!
      : ex.recurring_price.value !== null && ex.recurring_price.value > today + 0.005
        ? ex.recurring_price.value
        : null;
  return regular === null ? null : { today, regular, termMonths: chargeTermMonths(ex) };
}

const FIRST_YEAR = /\b(?:first|1st)\s+(?:yr|year)\b|\bfor\s+(?:the\s+first\s+|a\s+|one\s+|1\s+)(?:yr|year)\b|\byear\s+(?:one|1)\b|\b(?:first|for)\s+12\s+months\b/i;
const MONTHS_TERM = /\b(?:first|for(?:\s+the\s+first)?)\s+(\d{1,2})\s+months?\b/i;
const SHORT_TERM = /\b\d+[- ]?(?:days?|weeks?)\b(?!\s*(?:money|refund|guarantee|return))|\btrial\b/i;

/**
 * Months that today's charge covers, from the page's own words: a trial or a
 * term in days or weeks is short (under a month); "first yr" is 12. null when
 * the page doesn't say.
 */
export function chargeTermMonths(ex: Extraction): number | null {
  const trial = ex.trial_days.value ?? 0;
  if (trial > 0) return Math.floor(trial / 30);
  const text = [ex.price_today.quote, ex.recurring_price.quote, ex.billing_period.quote, ex.trial_converts_on_or_after.quote]
    .filter(Boolean)
    .join(" ");
  if (FIRST_YEAR.test(text)) return 12;
  const m = text.match(MONTHS_TERM);
  if (m) return Number(m[1]);
  if (SHORT_TERM.test(text)) return 0;
  return null;
}

/** "for 6 months" (a term), as opposed to "every 6 months" (a period that repeats). */
const TERM_FOR = /\bfor\s+(?:the\s+first\s+)?(?:\d+|three|six|nine)\s+months?\b|\bfirst\s+\d+\s+months?\b|\b\d+[- ]month\s+(?:term|plan|intro)/i;
const REPEATS = /\b(?:every|each|per)\s+(?:\d+\s+|three\s+|six\s+)?(?:months?|quarters?)\b|\/\s*(?:qtr|quarter|\d+\s*mo)|\bquarterly\b|semi-?annual|twice a year/i;

/** A prepaid intro term shorter than a year whose renewal is a different deal. */
function shortTerm(ex: Extraction, today: number | null, recurring: number | null, prepaid: number | null): boolean {
  if (prepaid === null || prepaid >= 12 || (today ?? recurring) === null) return false;
  const quotes = [ex.price_today.quote, ex.recurring_price.quote, ex.billing_period.quote].filter(Boolean).join(" ");
  if (ex.renewal_price?.value != null && ex.renewal_price.value !== recurring) return true;
  return TERM_FOR.test(quotes) && !REPEATS.test(quotes);
}

/** "2% online store transaction fee": charged on the user's own sales, not at checkout. */
const SELLER_SIDE = /online store|(?:of|on) (?:your |each |every )?(?:sales|revenue)|per sale|commission|sales fee/i;

export function isSellerSideFee(f: Extraction["added_fees"][number]): boolean {
  return SELLER_SIDE.test(`${f.name} ${f.quote}`);
}

/** Percentage fees charged at checkout (no dollar amount on the page). */
export function checkoutPercentFees(ex: Extraction): Extraction["added_fees"] {
  return ex.added_fees.filter((f) => f.amount === null && f.percent != null && f.percent > 0 && !isSellerSideFee(f));
}

/**
 * The early-termination fee as words that fit "Cancelling early costs …":
 * 59.99 → "$59.99", "50% of remaining payments" → as is. A sentence such as
 * "Early cancel fees apply; see terms" → null.
 */
export function describeFee(fee: number | string | null, fmt: (n: number) => string): string | null {
  const amount = feeAmount(fee);
  if (amount !== null) return fmt(amount);
  if (typeof fee !== "string") return null;
  const t = fee.trim().replace(/\.$/, "");
  return t.length <= 60 && /^(?:up to\s+)?[$€£]?\d/i.test(t) && !/[;:!?]/.test(t) ? t : null;
}

/** A clear amount from an early-termination fee: 59.99 or "$59.99" → 59.99; a sentence → null. */
export function feeAmount(fee: number | string | null): number | null {
  if (typeof fee === "number") return Number.isFinite(fee) && fee > 0 ? fee : null;
  if (typeof fee !== "string") return null;
  const m = fee.trim().match(/^(?:US)?\$?\s*(\d{1,3}(?:,\d{3})*|\d+)(\.\d{1,2})?(?:\s*(?:USD|fee))?\.?$/i);
  return m ? Number(m[1].replace(/,/g, "") + (m[2] ?? "")) : null;
}

/** "1 month", "36 months". */
export function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** Currency of the page's prices; pages that don't say are assumed to be in US dollars. */
export function currencyOf(ex: Extraction): string {
  return ex.currency ?? "USD";
}

/** "$19.99" for US dollars, "149.00 EUR" for anything else. */
export function formatAmount(n: number, currency = "USD"): string {
  return currency === "USD" ? `$${n.toFixed(2)}` : `${n.toFixed(2)} ${currency}`;
}

/** A recurring charge expressed per month. "other" periods are taken at face value. */
export function toMonthly(amount: number, period: Extraction["billing_period"]["value"]): number {
  const perYear = period ? PERIODS_PER_YEAR[period] : undefined;
  return perYear ? (amount * perYear) / 12 : amount;
}

export function addedFeesTotal(ex: Extraction): number {
  return ex.added_fees.reduce((sum, f) => sum + (f.amount ?? 0), 0);
}

/**
 * True when price_today is a quoted total ("Total due today: $109.45") that
 * already contains the added fees, so they must not be added again.
 */
export function feesIncludedInToday(ex: Extraction): boolean {
  const today = ex.price_today.value;
  const fees = addedFeesTotal(ex);
  return today !== null && fees > 0 && fees < today && /\btotal\b/i.test(ex.price_today.quote ?? "");
}

const SUBSCRIPTION_STRICTNESS = { allow: 0, ask: 1, block: 2 } as const;

/**
 * True if changing `name` from `before` to `after` makes the rules stricter or
 * leaves them as they are. Agents may tighten the user's rules, never loosen them.
 */
export function isStricterOrEqual<K extends keyof Rules>(name: K, before: Rules[K], after: Rules[K]): boolean {
  switch (name) {
    case "monthly_budget_usd":
    case "max_commitment_months":
    case "max_added_fees_percent":
      return (after as number) <= (before as number);
    case "allow_subscriptions":
      return (
        SUBSCRIPTION_STRICTNESS[after as Rules["allow_subscriptions"]] >=
        SUBSCRIPTION_STRICTNESS[before as Rules["allow_subscriptions"]]
      );
    case "block_if_early_termination_fee":
    case "require_trial_reminder":
      return (after as boolean) || !(before as boolean);
    default:
      return false;
  }
}

const CANCEL_TEXT: Record<string, string> = {
  self_serve: "Cancel online, in your account or settings.",
  email: "Cancel by email.",
  chat: "Cancel through live chat.",
  phone: "Cancel by phone only.",
  mail: "Cancel by post only.",
  other: "The page describes how to cancel.",
};

/**
 * "How do I get out?": refund window, how to cancel and the cost of leaving
 * early, each only when backed by a quote (pass the extraction after
 * unverified quotes have been stripped). null means the page doesn't say.
 */
export function exitTerms(ex: Extraction): ExitTerms {
  const refund = ex.refund_window;
  const etf = ex.early_termination_fee;
  const fee = describeFee(etf.value, (n) => formatAmount(n, currencyOf(ex)));
  return {
    refund:
      refund && refund.value && refund.quote ? { text: oneSentence(refund.value), quote: refund.quote } : null,
    cancel:
      ex.cancel_method.value && ex.cancel_method.quote
        ? { text: CANCEL_TEXT[ex.cancel_method.value] ?? CANCEL_TEXT.other, quote: ex.cancel_method.quote }
        : null,
    early_exit:
      etf.value !== null && etf.quote
        ? { text: fee ? `Leaving early costs ${fee}.` : "There is a fee for cancelling early.", quote: etf.quote }
        : null,
  };
}

const oneSentence = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim().slice(0, 120);
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** First-year cost of a plan at its listed price; null when the period can't be counted. */
export function planFirstYear(price: number, period: BillingPeriod): number | null {
  if (period === "one_time") return round2(price);
  const perYear = PERIODS_PER_YEAR[period];
  return perYear ? round2(price * perYear) : null;
}

/**
 * Plans side by side: up to 4 plans whose prices are verified on the page
 * (pass the extraction after evidence checking), with a first-year cost
 * computed here, never by the model. The cheapest over a year is marked.
 * Fewer than two comparable plans → [].
 */
export function planRows(ex: Extraction): PlanRow[] {
  const rows = (ex.plans ?? [])
    .filter((p) => p.price !== null && p.price >= 0 && p.quote)
    .map((p) => ({ ...p, price: p.price as number, first_year: planFirstYear(p.price as number, p.period) }))
    .filter((p): p is typeof p & { first_year: number } => p.first_year !== null)
    .slice(0, 4);
  if (rows.length < 2) return [];
  // The plan being priced carries the required purchase, so its row matches
  // the card's first-year total. Rows are then not like for like: no "cheapest".
  const purchase = requiredPurchaseToday(ex);
  const priced = ex.recurring_price.value;
  if (purchase !== null && priced !== null) {
    const i = rows.findIndex((r) => r.period === ex.billing_period.value && Math.abs(r.price - priced) < 0.005);
    if (i >= 0) rows[i] = { ...rows[i], first_year: round2(rows[i].first_year + purchase) };
  }
  const min = Math.min(...rows.map((r) => r.first_year));
  const unique = purchase === null && rows.filter((r) => r.first_year === min).length === 1;
  return rows.map((r) => ({
    name: r.name,
    price: r.price,
    period: r.period,
    first_year: r.first_year,
    quote: r.quote,
    cheapest: unique && r.first_year === min,
  }));
}
