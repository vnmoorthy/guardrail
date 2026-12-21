import { describe, expect, it } from "vitest";
import { applyEvidenceCheck } from "../src/lib/check";
import { hasPlaceholder, normaliseExtraction, percentFee } from "../src/lib/evidence";
import { normaliseModelOutput } from "../src/lib/normalise-output";
import {
  computeCosts,
  evaluate,
  exitTerms,
  lockInMonths,
  NO_PRICE_MESSAGE,
  planRows,
} from "../src/lib/rules-engine";
import { ExtractionSchema } from "../src/lib/types";
import { EXIT_NOT_STATED, exitLines, exitText, firstYearLabel, needsPastedText, summarise } from "../src/lib/format";
import { ev, extraction, rules } from "./fixtures";

const rulesOf = (ex: ReturnType<typeof extraction>, over = {}) =>
  evaluate(ex, rules({ allow_subscriptions: "allow", ...over })).reasons.map((r) => r.rule);

describe("bug 3: prepaid is not lock-in", () => {
  it("$39 / year with a 12-month term is prepaid, not a commitment", () => {
    const ex = normaliseExtraction(
      extraction({
        price_today: ev(39, "$39 / year"),
        recurring_price: ev(39, "$39 / year"),
        billing_period: ev("annual" as const, "$39 / year"),
        commitment_months: ev(12, "$39 / year"),
      })
    );
    expect(lockInMonths(ex)).toBeNull();
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }));
    expect(r.reasons.map((x) => x.rule)).not.toContain("max_commitment_months");
    expect(r.reasons.find((x) => x.rule === "prepaid")?.message).toMatch(/^You pay for 12 months up front/);
    expect(r.decision).toBe("ALLOW");
  });
  it("a prepaid term over the spending limit blocks on the amount charged today", () => {
    const ex = extraction({
      price_today: ev(228, "$228 billed annually"),
      recurring_price: ev(228, "$228 billed annually"),
      billing_period: ev("annual" as const),
    });
    const r = evaluate(ex, rules({ monthly_budget_usd: 100 }));
    expect(r.reasons.find((x) => x.rule === "monthly_budget_usd")?.message).toBe(
      "Charges $228.00 today for 12 months up front — above your spending limit of $100 per purchase."
    );
  });
  it("an early-exit cost or remaining payments still lock you in", () => {
    const etf = extraction({
      recurring_price: ev(300),
      billing_period: ev("annual" as const),
      commitment_months: ev(12),
      early_termination_fee: ev(99),
    });
    expect(lockInMonths(etf)).toBe(12);
    const monthly = extraction({ recurring_price: ev(20), billing_period: ev("monthly" as const), commitment_months: ev(24) });
    expect(lockInMonths(monthly)).toBe(24);
    expect(rulesOf(monthly)).toContain("max_commitment_months");
    const twoYears = extraction({ recurring_price: ev(50), billing_period: ev("annual" as const), commitment_months: ev(24) });
    expect(lockInMonths(twoYears)).toBe(24);
  });
});

describe("bug 4: first-year total", () => {
  it("Squarespace annual: $228 today with $19/mo is one prepaid year, and 2% is never $2", () => {
    const ex = normaliseExtraction(
      extraction({
        price_today: ev(228, "$228 billed annually"),
        recurring_price: ev(19, "$19/mo"),
        billing_period: ev("monthly" as const, "$19/mo"),
        added_fees: [{ name: "Transaction fee", amount: 2, percent: null, quote: "2% online store transaction fee" }],
      })
    );
    const c = computeCosts(ex);
    expect(c.first_year_total).toBe(228);
    expect(c.first_year_breakdown).toBe("$228.00");
    expect(c.prepaid_months).toBe(12);
    expect(ex.added_fees[0]).toMatchObject({ amount: null, percent: 2 });
  });
  it("a dollar fee stays a dollar fee", () => {
    expect(percentFee({ name: "Fee", amount: 2, percent: null, quote: "$2 service fee" }).amount).toBe(2);
  });
  it("a required device cost with an amount is included; without one the total is a minimum", () => {
    const withAmount = computeCosts(
      extraction({
        price_today: ev(10),
        recurring_price: ev(10),
        billing_period: ev("monthly" as const),
        added_fees: [{ name: "Device", amount: 50, percent: null, quote: "plus a one-time device cost of $50" }],
      })
    );
    expect(withAmount.first_year_total).toBe(170);
    expect(withAmount.first_year_is_minimum).toBe(false);
    const without = computeCosts(
      extraction({
        price_today: ev(10),
        recurring_price: ev(10),
        billing_period: ev("monthly" as const),
        added_fees: [{ name: "Device", amount: null, percent: null, quote: "plus a one-time device cost" }],
      })
    );
    expect(without.first_year_total).toBe(120);
    expect(without.first_year_is_minimum).toBe(true);
    expect(without.first_year_breakdown).toContain("device (amount not shown)");
  });
});

describe("bug 5: per-month figures for terms billed up front", () => {
  it("uses the real charge when the page gives it", () => {
    const ex = normaliseExtraction(
      extraction({
        recurring_price: ev(7.99, "$7.99/month"),
        billing_period: ev("monthly" as const, "billed annually"),
        upfront_months: ev(12, "billed annually"),
        billed_upfront_total: ev(95.88, "$95.88 billed annually"),
      })
    );
    expect(ex.billing_period.value).toBe("annual");
    const c = computeCosts(ex);
    expect(c).toMatchObject({ due_today: 95.88, recurring: 95.88, first_year_total: 95.88, prepaid_months: 12 });
  });
  it("15 months up front without the charge: says it isn't shown and estimates it", () => {
    const ex = normaliseExtraction(
      extraction({
        recurring_price: ev(2.99, "$2.99/mo"),
        billing_period: ev("monthly" as const, "$2.99/mo"),
        upfront_months: ev(15, "for 15 months"),
      })
    );
    const c = computeCosts(ex);
    expect(c.first_year_total).toBe(44.85);
    expect(c.first_year_is_estimate).toBe(true);
    expect(c.upfront_charge_unknown).toBe(true);
    expect(evaluate(ex, rules()).reasons.find((r) => r.rule === "prepaid")?.message).toContain("bills 15 months up front");
  });
});

describe("bug 6: usage, no-card trials, top-ups", () => {
  it("usage-based prices are not due today", () => {
    const ex = normaliseExtraction(
      extraction({
        price_today: ev(0.0001, "$0.0001 billed per second"),
        recurring_price: ev(0.0001, "$0.0001 billed per second"),
        billing_period: ev("other" as const),
        usage_based: ev(true, "billed per second"),
      })
    );
    const c = computeCosts(ex);
    expect(c.due_today).toBeNull();
    expect(c.first_year_total).toBeNull();
    const rs = rulesOf(ex);
    expect(rs).toContain("usage_based");
    expect(rs).not.toContain("price_found");
    expect(rs).not.toContain("allow_subscriptions");
  });
  it("a trial with no credit card required doesn't convert by itself", () => {
    const ex = extraction({
      price_today: ev(0),
      recurring_price: ev(20),
      billing_period: ev("monthly" as const),
      trial_days: ev(14),
      trial_converts_on_or_after: ev("14-day free trial, then $20/month"),
      trial_requires_card: ev(false, "No credit card required"),
    });
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }));
    const trial = r.reasons.find((x) => x.rule === "require_trial_reminder");
    expect(trial?.severity).toBe("info");
    expect(trial?.message).toContain("can't turn into a paid plan by itself");
    expect(computeCosts(ex).first_year_total).toBe(0);
  });
  it("a one-off top-up is not a subscription", () => {
    const ex = normaliseExtraction(
      extraction({
        recurring_price: ev(10, "Top up $10"),
        billing_period: ev("monthly" as const, "Top up $10"),
      })
    );
    expect(ex.billing_period.value).toBe("one_time");
    expect(ex.price_today.value).toBe(10);
    expect(rulesOf(ex, { allow_subscriptions: "block" })).not.toContain("allow_subscriptions");
  });
  it("an auto-recharging top-up stays recurring", () => {
    const ex = normaliseExtraction(
      extraction({ recurring_price: ev(10, "Top up $10 with auto-recharge"), billing_period: ev("monthly" as const) })
    );
    expect(ex.billing_period.value).toBe("monthly");
  });
});

describe("bug 7: template placeholders are never shown", () => {
  it("detects placeholders", () => {
    for (const q of ["{ar}/year", "{{price}} per month", "${amount}", "[[cost]]", "%PRICE%"]) expect(hasPlaceholder(q)).toBe(true);
    expect(hasPlaceholder("$9.99/month")).toBe(false);
  });
  it("a placeholder quote is dropped even when it is literally on the page", () => {
    const page = "Pro plan {ar}/year. Cancel anytime in settings.";
    const ex = extraction({
      price_today: ev(120, "{ar}/year"),
      recurring_price: ev(120, "{ar}/year"),
      billing_period: ev("annual" as const, "{ar}/year"),
      other_catches: [{ name: "Price", quote: "{ar}/year" }],
    });
    const out = applyEvidenceCheck(ex, page, rules());
    const shown = JSON.stringify(out.reasons) + JSON.stringify(exitTerms(out.extraction));
    expect(shown).not.toContain("{ar}");
    expect(out.decision).not.toBe("ALLOW");
  });
});

describe("bug 8: no price found", () => {
  it("says the page may load prices with JavaScript", () => {
    expect(NO_PRICE_MESSAGE).toMatch(/JavaScript/);
    const r = evaluate(extraction(), rules());
    expect(r.reasons.find((x) => x.rule === "price_found")?.message).toBe(NO_PRICE_MESSAGE);
  });
});

describe("How do I get out?", () => {
  const page =
    "Pro $10/month. 30-day money-back guarantee. Cancel anytime in your account settings. Early termination fee of $50 applies.";
  it("builds each line from verified quotes only", () => {
    const ex = extraction({
      price_today: ev(10, "Pro $10/month"),
      recurring_price: ev(10, "Pro $10/month"),
      billing_period: ev("monthly" as const, "Pro $10/month"),
      refund_window: ev("30-day money-back guarantee", "30-day money-back guarantee"),
      cancel_method: ev("self_serve" as const, "Cancel anytime in your account settings"),
      early_termination_fee: ev(50, "Early termination fee of $50 applies"),
    });
    const out = applyEvidenceCheck(ex, page, rules());
    expect(exitTerms(out.extraction)).toEqual({
      refund: { text: "30-day money-back guarantee.", quote: "30-day money-back guarantee" },
      cancel: { text: "Cancel online, in your account or settings.", quote: "Cancel anytime in your account settings" },
      early_exit: { text: "Leaving early costs $50.00.", quote: "Early termination fee of $50 applies" },
    });
  });
  it("is null (not stated) when the quote isn't on the page", () => {
    const ex = extraction({
      refund_window: ev("60-day refund", "60-day refund"),
      cancel_method: ev("phone" as const, "Call to cancel"),
    });
    const out = applyEvidenceCheck(ex, page, rules());
    expect(exitTerms(out.extraction)).toEqual({ refund: null, cancel: null, early_exit: null });
    expect(EXIT_NOT_STATED).toBe("Not stated on this page. Ask the seller.");
  });
});

describe("Plans side by side", () => {
  const page = "Basic $10/month. Pro $100/year. Team $25/month. Enterprise {price}/month.";
  it("keeps only verified prices, computes the first year and marks the cheapest", () => {
    const ex = extraction({
      plans: [
        { name: "Basic", price: 10, period: "monthly", quote: "Basic $10/month" },
        { name: "Pro", price: 100, period: "annual", quote: "Pro $100/year" },
        { name: "Team", price: 25, period: "monthly", quote: "Team $99/month" },
        { name: "Enterprise", price: 5, period: "monthly", quote: "Enterprise {price}/month" },
        { name: "Ghost", price: 1, period: "monthly", quote: "Ghost $1/month" },
      ],
    });
    const rows = planRows(applyEvidenceCheck(ex, page, rules()).extraction);
    expect(rows).toEqual([
      { name: "Basic", price: 10, period: "monthly", first_year: 120, quote: "Basic $10/month", cheapest: false },
      { name: "Pro", price: 100, period: "annual", first_year: 100, quote: "Pro $100/year", cheapest: true },
    ]);
  });
  it("needs at least two comparable plans", () => {
    expect(planRows(extraction({ plans: [{ name: "A", price: 5, period: "monthly", quote: "A $5" }] }))).toEqual([]);
  });
  it("model output is capped at 4 plans and rows without a price are dropped", () => {
    const parsed = ExtractionSchema.parse(
      normaliseModelOutput({
        ...extraction(),
        plans: [1, 2, 3, 4, 5].map((n) => ({ name: `P${n}`, price: n, period: "monthly", quote: `$${n}` })).concat([
          { name: "X", price: null as unknown as number, period: "monthly", quote: "x" },
        ]),
      })
    );
    expect(parsed.plans).toHaveLength(4);
  });
  it("older saved extractions without the new fields still parse", () => {
    const parsed = ExtractionSchema.parse(extraction());
    expect(parsed.plans).toBeUndefined();
    expect(planRows(parsed)).toEqual([]);
    expect(exitTerms(parsed)).toEqual({ refund: null, cancel: null, early_exit: null });
  });
});

describe("exit terms and minimum totals in text output", () => {
  it("prints each way out, or that the page doesn't say", () => {
    const text = exitText({ exit: { refund: { text: "14-day money-back guarantee.", quote: "14-day money-back guarantee" }, cancel: null, early_exit: null } });
    expect(text).toBe(
      [
        "How do I get out?",
        '- Refund: 14-day money-back guarantee. On the page: "14-day money-back guarantee"',
        "- How to cancel: Not stated on this page. Ask the seller.",
        "- Cost to leave early: Not stated on this page. Ask the seller.",
      ].join("\n")
    );
    expect(exitLines({}).every((l) => l.text === EXIT_NOT_STATED)).toBe(true);
  });
  it("labels a total with an unpriced required cost as a minimum", () => {
    const c = computeCosts(
      extraction({ price_today: ev(10), billing_period: ev("one_time" as const), added_fees: [{ name: "Device", amount: null, percent: null, quote: "plus a device" }] })
    );
    expect(firstYearLabel(c)).toBe("at least $10.00");
  });
  it("the copied summary includes the exit terms", () => {
    const ex = extraction({ price_today: ev(5), billing_period: ev("one_time" as const) });
    const s = summarise({
      id: "x", decision: "ALLOW", reasons: [], extraction: ex, costs: computeCosts(ex), latency_ms: 1, llm_latency_ms: 1,
      model: "m", text_trimmed: false, exit: exitTerms(ex),
    });
    expect(s).toContain("How do I get out?");
    expect(s).toContain("- Refund: Not stated on this page. Ask the seller.");
  });
});

describe("Can't read this page?", () => {
  it("a no-price result opens the paste box; a priced one doesn't", () => {
    expect(needsPastedText(evaluate(extraction(), rules()))).toBe(true);
    expect(needsPastedText(evaluate(extraction({ price_today: ev(5), billing_period: ev("one_time" as const) }), rules()))).toBe(false);
  });
});
