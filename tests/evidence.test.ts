import { describe, expect, it } from "vitest";
import { applyEvidenceCheck } from "../src/lib/check";
import { fixPerMonthBilledAnnually, normaliseExtraction, isQuotedPerMonth, quoteAppearsIn, normaliseForMatch, verifyEvidence } from "../src/lib/evidence";
import { computeCosts, evaluate } from "../src/lib/rules-engine";
import { ev, extraction, rules } from "./fixtures";

const page = "Pro plan. US$22.99/mo — Annual, billed monthly.  Cancel  before 14 days for a full refund. Total $29.99 today.";

describe("quoteAppearsIn", () => {
  const norm = normaliseForMatch(page);
  it("matches ignoring case, whitespace and curly punctuation", () => {
    expect(quoteAppearsIn("cancel before 14 days", norm)).toBe(true);
    expect(quoteAppearsIn("US$22.99/mo – Annual, billed monthly", normaliseForMatch(page.replace("—", "–")))).toBe(true);
    expect(quoteAppearsIn("“Total $29.99 today.”", norm)).toBe(true);
  });
  it("accepts elided quotes when every piece is on the page", () => {
    expect(quoteAppearsIn("Pro plan... billed monthly", norm)).toBe(true);
    expect(quoteAppearsIn("Pro plan… billed weekly", norm)).toBe(false);
  });
  it("rejects paraphrases and changed numbers", () => {
    expect(quoteAppearsIn("Total $19.99 today", norm)).toBe(false);
    expect(quoteAppearsIn("You cannot cancel online", norm)).toBe(false);
  });
});

describe("verifyEvidence / applyEvidenceCheck", () => {
  it("flags reasons whose quote is not on the page and drops the quote", () => {
    const ex = extraction({
      price_today: ev(29.99, "Total $29.99 today."),
      billing_period: ev("one_time" as const, "Total $29.99 today."),
      early_termination_fee: ev(50, "Early termination fee: $50"),
    });
    expect(verifyEvidence(ex, page).unverifiedFields.has("early_termination_fee")).toBe(true);
    const r = applyEvidenceCheck(ex, page, rules());
    const etf = r.reasons.find((x) => x.rule === "block_if_early_termination_fee");
    expect(etf).toMatchObject({ evidence: null, evidence_unverified: true });
    expect(r.extraction.early_termination_fee.quote).toBeNull();
    expect(r.extraction.price_today.quote).toBe("Total $29.99 today.");
  });

  it("never ALLOWs when the price quote is not on the page", () => {
    const ex = extraction({ price_today: ev(9.99, "Only $9.99 today"), billing_period: ev("one_time" as const) });
    expect(evaluate(ex, rules()).decision).toBe("ALLOW");
    const r = applyEvidenceCheck(ex, page, rules());
    expect(r.decision).toBe("ASK");
    expect(r.reasons.map((x) => x.rule)).toContain("evidence");
  });

  it("keeps ALLOW when every quote is verified", () => {
    const ex = extraction({ price_today: ev(29.99, "Total $29.99 today"), billing_period: ev("one_time" as const) });
    expect(applyEvidenceCheck(ex, page, rules()).decision).toBe("ALLOW");
  });
});

describe("per-month price billed annually", () => {
  it("recognises the amount as a per-month price only next to a per-month marker", () => {
    expect(isQuotedPerMonth(499, "Premium plan $499/month billed annually")).toBe(true);
    expect(isQuotedPerMonth(22.99, "US$22.99/mo")).toBe(true);
    expect(isQuotedPerMonth(1499, "$1,499 per month")).toBe(true);
    expect(isQuotedPerMonth(499, "$1,499/month")).toBe(false);
    expect(isQuotedPerMonth(239.88, "Billed annually at $239.88 — just $19.99 a month")).toBe(false);
    expect(isQuotedPerMonth(599.88, "$599.88/yr ($49.99/mo)")).toBe(false);
  });

  it("fixes $499/month billed annually: budget blocks and first year is $5,988", () => {
    const raw = extraction({
      price_today: ev(499, "Premium plan $499/month billed annually"),
      recurring_price: ev(499, "Premium plan $499/month billed annually"),
      billing_period: ev("annual" as const, "billed annually"),
    });
    const ex = fixPerMonthBilledAnnually(raw);
    expect(ex.billing_period.value).toBe("monthly");
    expect(ex.commitment_months.value).toBe(12);
    expect(computeCosts(ex).first_year_total).toBe(5988);
    expect(evaluate(ex, rules()).reasons.map((r) => r.rule)).toContain("monthly_budget_usd");
  });

  it("leaves a genuine annual price alone", () => {
    const raw = extraction({
      recurring_price: ev(239.88, "US$239.88/yr"),
      billing_period: ev("annual" as const, "Annual, prepaid"),
    });
    expect(fixPerMonthBilledAnnually(raw)).toBe(raw);
  });
});

describe("normaliseExtraction", () => {
  it("drops a recurring price the model copied onto a one-time purchase", () => {
    const ex = normaliseExtraction(
      extraction({
        price_today: ev(39.99, "$39.99"),
        recurring_price: ev(39.99, "$39.99"),
        billing_period: ev("one_time" as const, "$39.99"),
      })
    );
    expect(ex.recurring_price.value).toBeNull();
    expect(evaluate(ex, rules()).decision).toBe("ALLOW");
  });
});
