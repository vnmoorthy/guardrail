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

  it("normalises annual prices to a monthly cost for the budget", () => {
    const ex = extraction({ recurring_price: ev(600), billing_period: ev("annual" as const) });
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }));
    expect(r.reasons.find((x) => x.rule === "monthly_budget_usd")).toBeUndefined();
    expect(r.decision).toBe("ALLOW");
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
    expect(c).toEqual({ due_today: 29.99, recurring: null, billing_period: "one_time", first_year_total: 29.99 });
  });

  it("monthly plan paid today: 12 payments in the first year", () => {
    const c = computeCosts(extraction({ price_today: ev(22.99), recurring_price: ev(22.99), billing_period: ev("monthly" as const) }));
    expect(c.first_year_total).toBe(275.88);
  });

  it("intro price today then the regular price", () => {
    const c = computeCosts(extraction({ price_today: ev(0.99), recurring_price: ev(14.95), billing_period: ev("monthly" as const) }));
    expect(c.first_year_total).toBe(Math.round((0.99 + 14.95 * 11) * 100) / 100);
  });

  it("30-day free trial delays the first monthly charge", () => {
    const c = computeCosts(extraction({ price_today: ev(0), recurring_price: ev(10), billing_period: ev("monthly" as const), trial_days: ev(30) }));
    expect(c.due_today).toBe(0);
    expect(c.first_year_total).toBe(110);
  });

  it("annual plan: one payment", () => {
    const c = computeCosts(extraction({ price_today: ev(120), recurring_price: ev(120), billing_period: ev("annual" as const) }));
    expect(c.first_year_total).toBe(120);
  });

  it("adds known fees once", () => {
    const c = computeCosts(extraction({ price_today: ev(50), added_fees: [{ name: "Shipping", amount: 5, quote: "Shipping $5" }] }));
    expect(c.first_year_total).toBe(55);
  });

  it("returns nulls when no price was found", () => {
    expect(computeCosts(extraction()).first_year_total).toBeNull();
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
