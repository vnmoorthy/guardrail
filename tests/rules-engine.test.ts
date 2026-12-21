import { describe, expect, it } from "vitest";
import { computeCosts, evaluate } from "../src/lib/rules-engine";
import { ev, extraction, rules } from "./fixtures";

describe("evaluate", () => {
  it("ALLOWs a one-time purchase under budget with no catches", () => {
    const ex = extraction({ price_today: ev(29.99, "eBook $29.99"), billing_period: ev("one_time" as const) });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("ALLOW");
    expect(r.reasons).toEqual([]);
  });

  it("BLOCKs a one-time purchase over the monthly budget and cites the price quote", () => {
    const ex = extraction({ price_today: ev(149, "Total $149.00"), billing_period: ev("one_time" as const) });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons[0]).toMatchObject({ rule: "monthly_budget_usd", severity: "block", evidence: "Total $149.00" });
  });

  it("treats a price exactly at the budget as within budget", () => {
    const ex = extraction({ price_today: ev(100), billing_period: ev("one_time" as const) });
    expect(evaluate(ex, rules()).decision).toBe("ALLOW");
  });

  it("judges a prepaid annual price by the amount charged, not a monthly share (bug 3)", () => {
    const ex = extraction({ recurring_price: ev(600), billing_period: ev("annual" as const) });
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }));
    expect(r.reasons.find((x) => x.rule === "monthly_budget_usd")?.message).toContain("$600.00 today for 12 months up front");
    expect(r.reasons.find((x) => x.rule === "prepaid")?.message).toContain("You pay for 12 months up front");
    expect(r.decision).toBe("BLOCK");
  });

  it("ASKs for a monthly subscription when the policy is ask", () => {
    const ex = extraction({ recurring_price: ev(9.99), billing_period: ev("monthly" as const), commitment_months: ev(1) });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("ASK");
    expect(r.reasons.map((x) => x.rule)).toContain("allow_subscriptions");
  });

  it("follows the subscription policy: allow → ALLOW, block → BLOCK", () => {
    const ex = extraction({ recurring_price: ev(9.99), billing_period: ev("monthly" as const) });
    expect(evaluate(ex, rules({ allow_subscriptions: "allow" })).decision).toBe("ALLOW");
    expect(evaluate(ex, rules({ allow_subscriptions: "block" })).decision).toBe("BLOCK");
  });

  it("BLOCKs an annual plan billed monthly (12-month commitment) under default rules", () => {
    const ex = extraction({
      recurring_price: ev(22.99, "US$22.99/mo"),
      billing_period: ev("monthly" as const),
      commitment_months: ev(12, "Annual, billed monthly"),
    });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.find((x) => x.rule === "max_commitment_months")?.evidence).toBe("Annual, billed monthly");
  });

  it("allows the commitment when the limit is raised", () => {
    const ex = extraction({ recurring_price: ev(22.99), billing_period: ev("monthly" as const), commitment_months: ev(12) });
    expect(evaluate(ex, rules({ max_commitment_months: 12, allow_subscriptions: "allow" })).decision).toBe("ALLOW");
  });

  it("BLOCKs an early-termination fee only when the rule is on", () => {
    const ex = extraction({ early_termination_fee: ev("50% of remaining payments") });
    const on = evaluate(ex, rules());
    expect(on.decision).toBe("BLOCK");
    expect(on.reasons[0].message).toContain("50% of remaining payments");
    const priced = { ...ex, price_today: ev(5) };
    expect(evaluate(priced, rules({ block_if_early_termination_fee: false })).decision).toBe("ALLOW");
  });

  it("formats numeric early-termination fees as dollars", () => {
    const r = evaluate(extraction({ early_termination_fee: ev(59.99) }), rules());
    expect(r.reasons[0].message).toContain("$59.99");
  });

  it("BLOCKs added fees above the percentage limit, notes them when within it", () => {
    const over = extraction({ price_today: ev(50), added_fees: [{ name: "Service fee", amount: 7.5, quote: "Service fee $7.50" }] });
    const r1 = evaluate(over, rules());
    expect(r1.decision).toBe("BLOCK");
    expect(r1.reasons[0]).toMatchObject({ rule: "max_added_fees_percent", evidence: "Service fee $7.50" });

    const under = extraction({ price_today: ev(50), added_fees: [{ name: "Service fee", amount: 2, quote: "Service fee $2" }] });
    const r2 = evaluate(under, rules());
    expect(r2.decision).toBe("ALLOW");
    expect(r2.reasons[0].severity).toBe("info");
  });

  it("ignores fees with unknown amounts", () => {
    const ex = extraction({ price_today: ev(20), added_fees: [{ name: "Taxes", amount: null, quote: "plus taxes" }] });
    expect(evaluate(ex, rules()).decision).toBe("ALLOW");
  });

  it("ASKs instead of allowing when no price was found on the page", () => {
    const r = evaluate(extraction(), rules());
    expect(r.decision).toBe("ASK");
    expect(r.reasons[0].rule).toBe("price_found");
  });

  it("ASKs for a free trial with a reminder; info only when reminders are off", () => {
    const ex = extraction({
      price_today: ev(0),
      trial_converts_on_or_after: ev("30-day free trial, then $14.95/month"),
      trial_days: ev(30),
    });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("ASK");
    expect(r.reasons[0].message).toContain("set a reminder");
    const off = evaluate(ex, rules({ require_trial_reminder: false }));
    expect(off.decision).toBe("ALLOW");
    expect(off.reasons[0].severity).toBe("info");
  });

  it("ASKs about pre-ticked add-ons and names them", () => {
    const ex = extraction({
      price_today: ev(20),
      pre_ticked_addons: [{ name: "Protection plan", price_impact: "+$4.99", quote: "☑ Protection plan +$4.99" }],
    });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("ASK");
    expect(r.reasons[0].message).toContain("Protection plan (+$4.99)");
  });

  it("enforces the per-purchase max_price_usd cap", () => {
    const ex = extraction({ price_today: ev(45), billing_period: ev("one_time" as const) });
    expect(evaluate(ex, rules(), { max_price_usd: 50 }).decision).toBe("ALLOW");
    const r = evaluate(ex, rules(), { max_price_usd: 40 });
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons[0].rule).toBe("max_price_usd");
  });

  it("ASKs when cancellation is phone- or mail-only", () => {
    expect(evaluate(extraction({ cancel_method: ev("phone" as const) }), rules()).decision).toBe("ASK");
    expect(evaluate(extraction({ cancel_method: ev("mail" as const) }), rules()).decision).toBe("ASK");
    expect(evaluate(extraction({ price_today: ev(5), cancel_method: ev("self_serve" as const) }), rules()).decision).toBe("ALLOW");
  });

  it("never lets informational catches change the verdict", () => {
    const ex = extraction({ price_today: ev(5), other_catches: [{ name: "Intro price for 3 months", quote: "for 3 months" }] });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("ALLOW");
    expect(r.reasons).toHaveLength(1);
  });

  it("BLOCK wins over ASK when both fire", () => {
    const ex = extraction({
      recurring_price: ev(9.99),
      billing_period: ev("monthly" as const),
      commitment_months: ev(12),
    });
    const r = evaluate(ex, rules());
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.map((x) => x.severity)).toEqual(expect.arrayContaining(["ask", "block"]));
  });

  it("is deterministic", () => {
    const ex = extraction({ recurring_price: ev(9.99), billing_period: ev("monthly" as const) });
    expect(evaluate(ex, rules())).toEqual(evaluate(ex, rules()));
  });
});

describe("computeCosts", () => {
  it("one-time purchase: first year = price today", () => {
    const c = computeCosts(extraction({ price_today: ev(29.99), billing_period: ev("one_time" as const) }));
    expect(c).toMatchObject({ currency: "USD", due_today: 29.99, recurring: null, billing_period: "one_time", first_year_total: 29.99, first_year_breakdown: "$29.99", first_year_is_minimum: false });
  });

  it("monthly plan paid today: 12 payments in the first year", () => {
    const c = computeCosts(extraction({ price_today: ev(22.99), recurring_price: ev(22.99), billing_period: ev("monthly" as const) }));
    expect(c.first_year_total).toBe(275.88);
    expect(c.first_year_breakdown).toBe("12 × $22.99");
  });

  it("intro price today then the regular price", () => {
    const c = computeCosts(extraction({ price_today: ev(0.99), recurring_price: ev(14.95), billing_period: ev("monthly" as const) }));
    expect(c.first_year_total).toBe(Math.round((0.99 + 14.95 * 11) * 100) / 100);
    expect(c.first_year_breakdown).toBe("$0.99 today + 11 × $14.95");
  });

  it("30-day free trial delays the first monthly charge", () => {
    const c = computeCosts(extraction({ price_today: ev(0), recurring_price: ev(10), billing_period: ev("monthly" as const), trial_days: ev(30) }));
    expect(c.due_today).toBe(0);
    expect(c.first_year_total).toBe(110);
    expect(c.first_year_breakdown).toBe("11 × $10.00 after a 30-day free trial");
  });

  it("annual plan: one payment", () => {
    const c = computeCosts(extraction({ price_today: ev(120), recurring_price: ev(120), billing_period: ev("annual" as const) }));
    expect(c.first_year_total).toBe(120);
    expect(c.first_year_breakdown).toBe("$120.00");
  });

  it("adds known fees once", () => {
    const c = computeCosts(extraction({ price_today: ev(50), added_fees: [{ name: "Shipping", amount: 5, quote: "Shipping $5" }] }));
    expect(c.first_year_total).toBe(55);
    expect(c.first_year_breakdown).toBe("$50.00 + $5.00 shipping");
  });

  it("returns nulls when no price was found", () => {
    expect(computeCosts(extraction()).first_year_total).toBeNull();
    expect(computeCosts(extraction()).first_year_breakdown).toBeNull();
  });
});

describe("computeCosts trial boundaries", () => {
  const monthly = (trialDays: number) =>
    computeCosts(extraction({ price_today: ev(0), recurring_price: ev(10), billing_period: ev("monthly" as const), trial_days: ev(trialDays) }))
      .first_year_total;
  it.each([
    [7, 120],
    [14, 120],
    [30, 110],
    [60, 100],
    [90, 90],
  ])("%i-day trial → $%i in the first year", (days, total) => {
    expect(monthly(days)).toBe(total);
  });
});

describe("spending limit counts what is charged today (F21)", () => {
  it("blocks $599 due today even when the monthly price is within the limit", () => {
    const ex = extraction({
      price_today: ev(599, "$599.00 due today for equipment"),
      recurring_price: ev(19.99, "Monitoring is $19.99/month"),
      billing_period: ev("monthly" as const, "Monitoring is $19.99/month"),
    });
    const r = evaluate(ex, rules({ monthly_budget_usd: 100 }));
    expect(r.decision).toBe("BLOCK");
    const budget = r.reasons.filter((x) => x.rule === "monthly_budget_usd");
    expect(budget).toHaveLength(1);
    expect(budget[0]?.message).toContain("Charges $599.00 today");
  });
  it("blocks a prepaid $1,188 a year billed today", () => {
    const ex = extraction({
      price_today: ev(1188, "$1,188 per year, billed today"),
      recurring_price: ev(1188, "$1,188 per year, billed today"),
      billing_period: ev("annual" as const, "per year"),
    });
    const r = evaluate(ex, rules({ monthly_budget_usd: 100 }));
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.some((x) => x.message.includes("Charges $1188.00 today"))).toBe(true);
  });
  it("reports one reason, not two, when the monthly price is also what's due today", () => {
    const ex = extraction({ price_today: ev(499), recurring_price: ev(499), billing_period: ev("monthly" as const) });
    expect(evaluate(ex, rules()).reasons.filter((x) => x.rule === "monthly_budget_usd")).toHaveLength(1);
  });
});

describe("weekly billing (F22)", () => {
  it("converts $69.99 a week to a monthly cost and a 52-payment first year", () => {
    const ex = extraction({
      price_today: ev(69.99),
      recurring_price: ev(69.99),
      billing_period: ev("weekly" as const),
    });
    const r = evaluate(ex, rules({ monthly_budget_usd: 100 }));
    expect(r.reasons.find((x) => x.rule === "monthly_budget_usd")?.message).toContain("$303.29 a month");
    expect(computeCosts(ex).first_year_total).toBe(3639.48);
  });
  it("biweekly is 26 payments a year", () => {
    const ex = extraction({ price_today: ev(10), recurring_price: ev(10), billing_period: ev("biweekly" as const) });
    expect(computeCosts(ex).first_year_total).toBe(260);
  });
});

describe("first-year total without double counting (F23)", () => {
  it("Coursera: $199 today, $199/year, 7-day trial mentioned → $199", () => {
    const ex = extraction({
      price_today: ev(199),
      recurring_price: ev(199),
      billing_period: ev("annual" as const),
      trial_days: ev(7),
    });
    expect(computeCosts(ex).first_year_total).toBe(199);
  });
  it("a free trial (nothing today) still delays the first charge", () => {
    const ex = extraction({ price_today: ev(0), recurring_price: ev(10), billing_period: ev("monthly" as const), trial_days: ev(30) });
    expect(computeCosts(ex).first_year_total).toBe(110);
  });
  it("concert ticket: fees inside a quoted total are not added twice", () => {
    const ex = extraction({
      price_today: ev(109.45, "Total due today: $109.45"),
      billing_period: ev("one_time" as const),
      added_fees: [{ name: "Service and facility fees", amount: 29.45, quote: "Fees $29.45" }],
    });
    expect(computeCosts(ex).first_year_total).toBe(109.45);
    const fee = evaluate(ex, rules()).reasons.find((x) => x.rule === "max_added_fees_percent");
    expect(fee?.message).toContain("36.8%");
  });
  it("fees on top of a headline price are still added", () => {
    const ex = extraction({
      price_today: ev(80, "Ticket $80.00"),
      billing_period: ev("one_time" as const),
      added_fees: [{ name: "Fees", amount: 29.45, quote: "Fees $29.45" }],
    });
    expect(computeCosts(ex).first_year_total).toBe(109.45);
  });
});

describe("early-termination fee wording (F24)", () => {
  it("quotes a text fee instead of 'Cancelling early costs <text>'", () => {
    const ex = extraction({ price_today: ev(10), early_termination_fee: ev("Early cancel fees apply") });
    const msg = evaluate(ex, rules()).reasons.find((x) => x.rule === "block_if_early_termination_fee")?.message;
    expect(msg).toBe("This plan has an early-cancellation fee; your rules block those.");
  });
  it("never writes 'Cancelling early costs' before a sentence (F35)", () => {
    for (const text of ["Early cancel fees apply; see agreement for details.", "Fees may apply", "Yes"]) {
      const msg = evaluate(extraction({ price_today: ev(10), early_termination_fee: ev(text) }), rules()).reasons.find(
        (x) => x.rule === "block_if_early_termination_fee"
      )?.message;
      expect(msg).toBe("This plan has an early-cancellation fee; your rules block those.");
    }
  });
  it("formats amounts given as text and keeps short percentage fees", () => {
    const msg = (fee: string) =>
      evaluate(extraction({ price_today: ev(10), early_termination_fee: ev(fee) }), rules()).reasons.find(
        (x) => x.rule === "block_if_early_termination_fee"
      )?.message;
    expect(msg("$1,200")).toBe("Cancelling early costs $1200.00; your rules block early-cancellation fees.");
    expect(msg("59.99")).toContain("costs $59.99;");
    expect(msg("75% of remaining monthly fees")).toContain("costs 75% of remaining monthly fees;");
  });
});

describe("pluralization (F36)", () => {
  it("says '1 month' and '36 months', never 'month(s)'", () => {
    const ex = extraction({ recurring_price: ev(9.99), billing_period: ev("monthly" as const), commitment_months: ev(36) });
    const msg = evaluate(ex, rules({ max_commitment_months: 1 })).reasons.find((x) => x.rule === "max_commitment_months")?.message;
    expect(msg).toBe("This locks you in for 36 months; your maximum commitment is 1 month.");
    const msg2 = evaluate({ ...ex, commitment_months: ev(2) }, rules({ max_commitment_months: 0 })).reasons.find(
      (x) => x.rule === "max_commitment_months"
    )?.message;
    expect(msg2).toBe("This locks you in for 2 months; your maximum commitment is 0 months.");
  });
  it("names one pre-selected add-on in the singular and several in the plural", () => {
    const addon = (name: string) => ({ name, price_impact: null, quote: name });
    const one = evaluate(extraction({ price_today: ev(5), pre_ticked_addons: [addon("Insurance")] }), rules());
    expect(one.reasons.find((x) => x.rule === "pre_ticked_addons")?.message).toBe(
      "An add-on is pre-selected at checkout: Insurance. Untick it or confirm you want it."
    );
    const two = evaluate(extraction({ price_today: ev(5), pre_ticked_addons: [addon("Insurance"), addon("Gift wrap")] }), rules());
    expect(two.reasons.find((x) => x.rule === "pre_ticked_addons")?.message).toBe(
      "2 add-ons are pre-selected at checkout: Insurance, Gift wrap. Untick them or confirm you want them."
    );
  });
  it("leaves out an 'other billing' label", () => {
    const ex = extraction({ recurring_price: ev(5), billing_period: ev("other" as const) });
    const msg = evaluate(ex, rules()).reasons.find((x) => x.rule === "allow_subscriptions")?.message;
    expect(msg).toBe("This is a recurring subscription at $5.00 — your rules say to ask before subscribing.");
  });
});

describe("other currencies (F26)", () => {
  const eur = extraction({
    currency: "EUR",
    price_today: ev(149, "Abonnement Premium: 149 € par mois"),
    recurring_price: ev(149, "Abonnement Premium: 149 € par mois"),
    billing_period: ev("monthly" as const),
  });
  it("asks instead of comparing euros with a dollar limit, and never says $", () => {
    const r = evaluate(eur, rules({ monthly_budget_usd: 100, allow_subscriptions: "allow" }));
    expect(r.decision).toBe("ASK");
    expect(r.reasons.map((x) => x.rule)).toContain("currency");
    expect(r.reasons.map((x) => x.rule)).not.toContain("monthly_budget_usd");
    expect(r.reasons.every((x) => !x.message.includes("$149"))).toBe(true);
    expect(computeCosts(eur).currency).toBe("EUR");
  });
  it("treats a page without a currency as US dollars", () => {
    expect(computeCosts(extraction({ price_today: ev(5) })).currency).toBe("USD");
  });
});
