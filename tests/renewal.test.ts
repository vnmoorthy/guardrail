/**
 * First-year totals around renewals: only charges that fall within the first
 * 12 months count. A renewal price counts only from a verified quote that
 * shows that amount and names the same plan as the price.
 */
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

describe("annual promo, then annual renewal (Norton)", () => {
  const q = "$29.99 first yr ... renewal price of $59.99/year";
  const page = "Norton 360 Standard $29.99 first yr. See offer details: renewal price of $59.99/year.";
  const ex = () =>
    extraction({
      price_today: ev(29.99, "$29.99 first yr"),
      recurring_price: ev(59.99, "renewal price of $59.99/year"),
      billing_period: ev("annual" as const, q),
    });
  it("first year is today's charge, with the renewal as a separate note", () => {
    const r = judge(ex(), page, { allow_subscriptions: "allow", monthly_budget_usd: 50 });
    expect(r.costs.first_year_total).toBe(29.99);
    expect(r.costs.renewal_note).toBe("Renews at $59.99/year after the first year.");
    expect(r.costs.first_year_is_estimate).toBeFalsy();
  });
  it("the spending limit judges today's charge and notes the higher renewal", () => {
    const r = judge(ex(), page, { allow_subscriptions: "allow", monthly_budget_usd: 50 });
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd" && x.severity === "block")).toBe(false);
    expect(r.decision).not.toBe("BLOCK");
    expect(r.reasons.some((x) => x.severity === "info" && /59\.99/.test(x.message) && /first year/.test(x.message))).toBe(true);
  });
  it("still blocks when today's charge itself is over the limit", () => {
    const r = judge(ex(), page, { allow_subscriptions: "allow", monthly_budget_usd: 20 });
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd" && x.severity === "block" && /29\.99/.test(x.message))).toBe(true);
  });
  it("same when the model puts the promo in recurring_price and the page states the renewal", () => {
    const e = extraction({
      price_today: ev(29.99, "$29.99 first yr"),
      recurring_price: ev(29.99, "$29.99 first yr"),
      billing_period: ev("annual" as const, "$29.99 first yr"),
      renewal_price: ev(59.99, "renewal price of $59.99/year"),
      renewal_period: ev("annual" as const, "renewal price of $59.99/year"),
    });
    const r = judge(e, page, { allow_subscriptions: "allow", monthly_budget_usd: 50 });
    expect(r.costs.first_year_total).toBe(29.99);
    expect(r.costs.renewal_note).toBe("Renews at $59.99/year after the first year.");
  });
});

describe("6-month promo, then monthly", () => {
  const term = "Cost for 6 months: $71.94";
  it("counts the term and the monthly renewals inside the year", () => {
    const e = extraction({ price_today: ev(71.94, term), recurring_price: ev(71.94, term), billing_period: ev("semiannual" as const, term) });
    const r = judge(e, `${term}, then renews to monthly plan at $12.99/month`, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(149.88);
    expect(r.costs.first_year_is_estimate).toBeFalsy();
  });
});

describe("7-day $1 trial, then annual", () => {
  const q = "$1 for a 7-day trial, then $2,400 per year";
  it("the annual charge falls within the year and is counted", () => {
    const e = extraction({
      price_today: ev(1, q),
      recurring_price: ev(2400, q),
      billing_period: ev("annual" as const, q),
      trial_days: ev(7, q),
    });
    const r = judge(e, q, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(2401);
    expect(r.costs.first_year_is_estimate).toBeFalsy();
    expect(r.costs.renewal_note ?? null).toBeNull();
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd" && /2,?400/.test(x.message))).toBe(true);
  });
});

describe("no stated term", () => {
  const q = "$1 today, then $2,400 per year";
  it("assumes the larger charge falls in year one and marks the total as an estimate", () => {
    const e = extraction({ price_today: ev(1, q), recurring_price: ev(2400, q), billing_period: ev("annual" as const, q) });
    const r = judge(e, q, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(2401);
    expect(r.costs.first_year_is_estimate).toBe(true);
    expect(r.costs.first_year_breakdown).toMatch(/estimate/);
    expect(r.decision).toBe("BLOCK");
  });
});

describe("renewal price needs a verified quote for the same plan", () => {
  const basic = "Disney+ Basic: $1.99/month for 3 months";
  const premium = "Disney+ Premium: $1.99/month for 3 months, then $13.99/month";
  const page = `${basic}, then $12.99/month. ${premium}.`;
  const base = {
    price_today: ev(1.99, basic),
    recurring_price: ev(1.99, basic),
    billing_period: ev("monthly" as const, basic),
  };
  it("drops a renewal quote that names a different plan", () => {
    const out = normaliseExtraction(
      extraction({ ...base, renewal_price: ev(13.99, premium), renewal_period: ev("monthly" as const, premium) }),
      page
    );
    expect(out.renewal_price?.value).not.toBe(13.99);
  });
  it("does not pick up another plan's renewal from the page", () => {
    const out = normaliseExtraction(extraction(base), `${basic}. ${premium}.`);
    expect(out.renewal_price ?? undefined).toBeUndefined();
  });
  it("drops a renewal whose quote doesn't show that amount", () => {
    const q = "Disney+ Basic renews at $12.99/month";
    const out = normaliseExtraction(
      extraction({ ...base, renewal_price: ev(13.99, q), renewal_period: ev("monthly" as const, q) }),
      `${basic}. ${q}.`
    );
    expect(out.renewal_price?.value).not.toBe(13.99);
  });
  it("drops a renewal whose quote isn't on the page", () => {
    const q = "Disney+ Basic renews at $13.99/month";
    const out = normaliseExtraction(
      extraction({ ...base, renewal_price: ev(13.99, q), renewal_period: ev("monthly" as const, q) }),
      `${basic}.`
    );
    expect(out.renewal_price ?? undefined).toBeUndefined();
  });
  it("keeps a verified renewal for the same plan", () => {
    const q = `${basic}, then $12.99/month`;
    const out = normaliseExtraction(
      extraction({ ...base, renewal_price: ev(12.99, q), renewal_period: ev("monthly" as const, q) }),
      page
    );
    expect(out.renewal_price?.value).toBe(12.99);
  });
});
