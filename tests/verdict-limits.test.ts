import { describe, expect, it } from "vitest";
import { priceWords, ruleLimit } from "../src/components/verdict-limits";
import type { CheckResult, Reason, Rules } from "../src/lib/types";

const RULES: Rules = {
  monthly_budget_usd: 100,
  allow_subscriptions: "ask",
  max_commitment_months: 12,
  block_if_early_termination_fee: true,
  max_added_fees_percent: 5,
  require_trial_reminder: true,
};

const ev = <T,>(value: T | null) => ({ value, quote: null });
const result = {
  site: "adt.com",
  trial_days: null,
  costs: { currency: "USD", due_today: 599, recurring: 49.99, billing_period: "monthly", first_year_total: 1148.89, first_year_breakdown: null },
  extraction: {
    commitment_months: ev(36),
    early_termination_fee: ev("75% of remaining"),
    trial_days: ev(null),
  },
} as unknown as CheckResult;

const reason = (rule: string, message = "x", severity: Reason["severity"] = "block"): Reason => ({ rule, severity, message, evidence: null });

describe("ruleLimit", () => {
  it("shows the spending limit and the amount the engine compared", () => {
    expect(ruleLimit(reason("monthly_budget_usd", "Charges $599.00 today — above your spending limit of $100 per purchase."), result, RULES)).toEqual({
      limit: "$100",
      page: "$599.00 today",
      href: "/rules#rule-budget",
    });
  });
  it("shows commitment months and links to the rule", () => {
    expect(ruleLimit(reason("max_commitment_months"), result, RULES)).toEqual({
      limit: "Up to 12 months",
      page: "36 months",
      href: "/rules#rule-commitment",
    });
  });
  it("is null for info notes, unknown rules and before rules load", () => {
    expect(ruleLimit(reason("max_commitment_months", "x", "info"), result, RULES)).toBeNull();
    expect(ruleLimit(reason("price_found"), result, RULES)).toBeNull();
    expect(ruleLimit(reason("max_commitment_months"), result, null)).toBeNull();
  });
});

describe("priceWords", () => {
  it("says the period in words", () => {
    expect(priceWords("$49.99", "monthly")).toBe("$49.99 a month");
    expect(priceWords("$199.00", "annual")).toBe("$199.00 a year");
    expect(priceWords("$599.00", null)).toBe("$599.00");
  });
});
