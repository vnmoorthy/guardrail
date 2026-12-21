import { describe, expect, it } from "vitest";
import { ev, extraction, rules } from "./fixtures";
import { applyEvidenceCheck } from "../src/lib/check";
import { normaliseExtraction } from "../src/lib/evidence";
import { computeCosts } from "../src/lib/rules-engine";
import type { Extraction } from "../src/lib/types";

function judge(ex: Extraction, page: string, over: Parameters<typeof rules>[0] = {}) {
  const r = applyEvidenceCheck(normaliseExtraction(ex, page), page, rules(over));
  return { ...r, costs: computeCosts(r.extraction) };
}

describe("per-month price billed yearly (model says annual)", () => {
  it('"$10 per user/month Billed yearly" is $10 a month, about $120 up front per user', () => {
    const page = "Basic $10 per user/month Billed yearly. Business $16 per user/month Billed yearly.";
    const ex = extraction({
      recurring_price: ev(10, "$10 per user/month"),
      billing_period: ev("annual" as const, "Billed yearly"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.costs.billing_period).toBe("monthly");
    expect(r.costs.recurring).toBe(10);
    expect(r.costs.first_year_total).toBe(120);
    expect(r.costs.first_year_is_estimate).toBe(true);
    expect(r.costs.first_year_breakdown).toContain("per user");
    expect(r.costs.first_year_breakdown).toContain("estimate");
    const b = r.reasons.find((x) => x.rule === "monthly_budget_usd");
    expect(b?.severity).toBe("block");
    expect(b?.message).toMatch(/about \$120.*estimate/);
  });

  it('a price quoted alone reads "per user/month" from the page right after it', () => {
    const page = "Basic $10 per user/month Billed yearly";
    const ex = extraction({ recurring_price: ev(10, "$10"), billing_period: ev("annual" as const, "Billed yearly") });
    const r = judge(ex, page, { allow_subscriptions: "allow", monthly_budget_usd: 500 });
    expect(r.costs.billing_period).toBe("monthly");
    expect(r.costs.first_year_total).toBe(120);
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd")).toBe(false);
  });

  it('"$20/mo billed annually" is about $240 up front', () => {
    const q = "$20/mo billed annually";
    const ex = extraction({ recurring_price: ev(20, q), billing_period: ev("annual" as const, q) });
    const r = judge(ex, `Pro ${q}`, { allow_subscriptions: "allow" });
    expect(r.costs.recurring).toBe(20);
    expect(r.costs.first_year_total).toBe(240);
    expect(r.costs.first_year_is_estimate).toBe(true);
    expect(r.decision).toBe("BLOCK");
  });

  it('"$120/year ($10/month)" uses the printed yearly total', () => {
    const q = "$120/year ($10/month)";
    const ex = extraction({ recurring_price: ev(10, q), billing_period: ev("annual" as const, q) });
    const r = judge(ex, `Plus ${q}`, { allow_subscriptions: "allow" });
    expect(r.costs.recurring).toBe(120);
    expect(r.costs.billing_period).toBe("annual");
    expect(r.costs.first_year_total).toBe(120);
    expect(r.costs.first_year_is_estimate).toBeFalsy();
    expect(r.costs.upfront_charge_unknown).toBe(false);
  });

  it('"$120/year ($10/month)" read as $120 annual stays $120', () => {
    const q = "$120/year ($10/month)";
    const ex = extraction({ recurring_price: ev(120, q), billing_period: ev("annual" as const, q) });
    const r = judge(ex, `Plus ${q}`, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(120);
    expect(r.costs.recurring).toBe(120);
  });

  it('"$8 per month, paid yearly" is about $96 up front', () => {
    const q = "$8 per month, paid yearly";
    const ex = extraction({ recurring_price: ev(8, q), billing_period: ev("annual" as const, q) });
    const r = judge(ex, `Plus ${q}`, { allow_subscriptions: "allow" });
    expect(r.costs.billing_period).toBe("monthly");
    expect(r.costs.first_year_total).toBe(96);
    expect(r.costs.first_year_is_estimate).toBe(true);
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd")).toBe(false);
  });

  it('"$59.99/year" and "$199 for 12 months" are untouched', () => {
    for (const [v, q] of [[59.99, "$59.99/year"], [199, "$199 for 12 months"]] as const) {
      const ex = extraction({ recurring_price: ev(v, q), billing_period: ev("annual" as const, q) });
      const r = judge(ex, q, { allow_subscriptions: "allow", monthly_budget_usd: 500 });
      expect(r.costs.billing_period).toBe("annual");
      expect(r.costs.first_year_total).toBe(v);
    }
  });
});
