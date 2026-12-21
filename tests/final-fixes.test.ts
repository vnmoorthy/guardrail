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

describe("a trial belongs to the plan being priced", () => {
  const page =
    "Team $4 per user/month. Enterprise $21 per user/month. Start free for 30 days. Enterprise free trial: try Enterprise free for 30 days.";
  const plans = [
    { name: "Free", price: 0, period: "monthly" as const, quote: "Free $0" },
    { name: "Team", price: 4, period: "monthly" as const, quote: "Team $4 per user/month" },
    { name: "Enterprise", price: 21, period: "monthly" as const, quote: "Enterprise $21 per user/month" },
  ];
  it("GitHub: Team at $4/user/month gets no Enterprise-only 30-day trial", () => {
    const ex = extraction({
      recurring_price: ev(4, "$4 per user/month"),
      billing_period: ev("monthly" as const, "$4 per user/month"),
      trial_days: ev(30, "try Enterprise free for 30 days"),
      trial_converts_on_or_after: ev("30-day free trial of Enterprise", "try Enterprise free for 30 days"),
      plans,
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.extraction.trial_days.value).toBeNull();
    expect(r.costs.first_year_total).toBe(48);
    expect(r.costs.first_year_breakdown).not.toContain("trial");
    const note = r.reasons.find((x) => x.rule === "other_catches");
    expect(note?.message).toContain("The page mentions a 30-day trial for another plan");
    expect(note?.severity).toBe("info");
  });
  it("live GitHub wording: tier words outside the plans list ('Advanced Security') don't tie the trial to Team", () => {
    const page =
      "Team Advanced collaboration for individuals and organizations $4USDper user / month Enterprise $21USDper user / month Start free for 30 days";
    const ex = extraction({
      price_today: ev(4, "Team Advanced collaboration for individuals and organizations $4USDper user / month"),
      recurring_price: ev(4, "$4USDper user / month"),
      billing_period: ev("monthly" as const, "$4USDper user / month"),
      trial_days: ev(30, "Start free for 30 days"),
      trial_converts_on_or_after: ev("30-day free trial including GitHub Enterprise, Copilot, and Advanced Security", "Start free for 30 days"),
      plans,
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.extraction.trial_days.value).toBeNull();
    expect(r.reasons.some((x) => x.rule === "require_trial_reminder")).toBe(false);
    expect(r.reasons.find((x) => x.rule === "other_catches")?.message).toContain("30-day trial for another plan");
  });
  it("a trial for the priced plan still counts", () => {
    const ex = extraction({
      price_today: ev(0, "Start free for 30 days"),
      recurring_price: ev(21, "Enterprise $21 per user/month"),
      billing_period: ev("monthly" as const, "Enterprise $21 per user/month"),
      trial_days: ev(30, "try Enterprise free for 30 days"),
      trial_converts_on_or_after: ev("after 30 days", "try Enterprise free for 30 days"),
      plans,
    });
    const r = judge(ex, page, { allow_subscriptions: "allow", monthly_budget_usd: 500 });
    expect(r.extraction.trial_days.value).toBe(30);
    expect(r.costs.first_year_breakdown).toContain("30-day free trial");
  });
  it("when the plan can't be told, the trial is kept", () => {
    const ex = extraction({
      price_today: ev(0, "Start free for 30 days"),
      recurring_price: ev(4, "$4 per user/month"),
      billing_period: ev("monthly" as const, "$4 per user/month"),
      trial_days: ev(30, "Start free for 30 days"),
      trial_converts_on_or_after: ev("after 30 days", "Start free for 30 days"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.extraction.trial_days.value).toBe(30);
  });
});

import { CheckRequestSchema } from "../src/lib/types";
import { describeIssues } from "../src/lib/api";
import { BAD_URL_MESSAGE, normaliseUrlInput } from "../src/lib/url-input";

describe("typed addresses", () => {
  it("adds https:// to an address without it and keeps http(s) ones", () => {
    expect(normaliseUrlInput("linear.app/pricing")).toBe("https://linear.app/pricing");
    expect(normaliseUrlInput("  www.example.com ")).toBe("https://www.example.com");
    expect(normaliseUrlInput("example.com:8080/x")).toBe("https://example.com:8080/x");
    expect(normaliseUrlInput("http://example.com/a")).toBe("http://example.com/a");
    expect(normaliseUrlInput("HTTPS://example.com")).toBe("HTTPS://example.com");
  });
  it("refuses things that aren't web addresses", () => {
    for (const s of ["not a url", "", "pricing", "ftp://example.com/x", "javascript:alert(1)", "mailto:a@b.com", "file:///etc/passwd"]) {
      expect(normaliseUrlInput(s)).toBeNull();
    }
  });
  it("a bad url posted to the API gets the plain-words message, not 'url: Invalid URL'", () => {
    const parsed = CheckRequestSchema.safeParse({ url: "not a url" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(describeIssues(parsed.error.issues)).toBe(BAD_URL_MESSAGE);
    expect(BAD_URL_MESSAGE).toBe("Enter a full web address, like https://example.com/pricing.");
  });
  it("the API accepts an address without https://", () => {
    const parsed = CheckRequestSchema.safeParse({ url: "github.com/pricing" });
    expect(parsed.success && parsed.data.url).toBe("https://github.com/pricing");
  });
  it("other field errors keep their field name", () => {
    const parsed = CheckRequestSchema.safeParse({ url: "https://example.com", max_price_usd: -1 });
    expect(!parsed.success && describeIssues(parsed.error.issues)).toMatch(/^max_price_usd: /);
  });
});
