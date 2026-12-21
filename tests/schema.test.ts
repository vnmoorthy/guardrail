import { describe, expect, it } from "vitest";
import { CheckRequestSchema, ExtractionSchema, RulesSchema } from "../src/lib/types";
import { DEFAULT_RULES } from "../src/lib/store";
import { extraction, ev } from "./fixtures";

describe("RulesSchema", () => {
  it("accepts the defaults", () => {
    expect(RulesSchema.parse(DEFAULT_RULES)).toEqual(DEFAULT_RULES);
  });
  it.each([
    ["negative budget", { monthly_budget_usd: -1 }],
    ["zero budget", { monthly_budget_usd: 0 }],
    ["unknown subscription policy", { allow_subscriptions: "maybe" }],
    ["fractional months", { max_commitment_months: 1.5 }],
    ["fee percent over 100", { max_added_fees_percent: 101 }],
    ["string boolean", { require_trial_reminder: "yes" }],
  ])("rejects %s", (_label, over) => {
    expect(RulesSchema.safeParse({ ...DEFAULT_RULES, ...over }).success).toBe(false);
  });
  it("strict mode rejects unknown keys (used by PUT /api/rules)", () => {
    expect(RulesSchema.strict().safeParse({ ...DEFAULT_RULES, extra: 1 }).success).toBe(false);
  });
});

describe("ExtractionSchema", () => {
  it("accepts a complete extraction", () => {
    const ex = extraction({ price_today: ev(9.99), early_termination_fee: ev("50% of remaining") });
    expect(ExtractionSchema.safeParse(ex).success).toBe(true);
  });
  it("rejects a price given as a string", () => {
    const bad = { ...extraction(), price_today: { value: "$9.99", quote: "$9.99" } };
    expect(ExtractionSchema.safeParse(bad).success).toBe(false);
  });
  it("maps an unknown billing period to \"other\" instead of failing (F22)", () => {
    const odd = { ...extraction(), billing_period: { value: "every-4-weeks", quote: "x" } };
    const p = ExtractionSchema.safeParse(odd);
    expect(p.success).toBe(true);
    expect(p.data?.billing_period.value).toBe("other");
  });
  it("accepts weekly and biweekly billing (F22)", () => {
    for (const value of ["weekly", "biweekly"]) {
      const p = ExtractionSchema.safeParse({ ...extraction(), billing_period: { value, quote: "x" } });
      expect(p.data?.billing_period.value).toBe(value);
    }
  });
  it("reads the currency code and drops a malformed one (F26)", () => {
    expect(ExtractionSchema.parse({ ...extraction(), currency: "eur" }).currency).toBe("EUR");
    expect(ExtractionSchema.parse({ ...extraction(), currency: "euros" }).currency).toBeNull();
    expect(ExtractionSchema.parse(extraction()).currency).toBeUndefined();
  });
  it("rejects a missing field", () => {
    const { price_today: _omit, ...rest } = extraction();
    expect(ExtractionSchema.safeParse(rest).success).toBe(false);
  });
});

describe("CheckRequestSchema", () => {
  it("needs a url or page text", () => {
    const r = CheckRequestSchema.safeParse({ intent: "buy" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Provide a page URL or paste the page text.");
  });
  it("rejects malformed URLs and blank text", () => {
    expect(CheckRequestSchema.safeParse({ url: "not a url" }).success).toBe(false);
    expect(CheckRequestSchema.safeParse({ pageText: "   " }).success).toBe(false);
  });
  it("accepts text with a source", () => {
    const r = CheckRequestSchema.safeParse({ pageText: "Plan $5/mo", source: "extension" });
    expect(r.success).toBe(true);
  });
  it("never carries caller-supplied rules into a check", () => {
    const r = CheckRequestSchema.safeParse({ pageText: "Plan $5/mo", rules: { monthly_budget_usd: 100000 } });
    expect(r.success && "rules" in r.data).toBe(false);
  });
});
