import { describe, expect, it } from "vitest";
import { ev, extraction, rules } from "./fixtures";
import { applyEvidenceCheck } from "../src/lib/check";
import { normaliseExtraction } from "../src/lib/evidence";
import type { Extraction } from "../src/lib/types";

function judge(ex: Extraction, page: string) {
  return applyEvidenceCheck(normaliseExtraction(ex, page), page, rules({ allow_subscriptions: "allow", monthly_budget_usd: 10000 }));
}
const lockBlock = (r: ReturnType<typeof judge>) =>
  r.reasons.find((x) => x.rule === "max_commitment_months" && x.severity === "block");

function withCommitment(months: number, quote: string, price = 20) {
  return extraction({
    recurring_price: ev(price, `$${price}/mo`),
    billing_period: ev("monthly" as const, `$${price}/mo`),
    commitment_months: ev(months, quote),
  });
}

describe("a discount or price period is not a commitment", () => {
  const cleared: [string, number, string][] = [
    [
      "Standard $20/mo. Businesses with 10,000+ contacts can save 15% on their first 12 months. Cancel or downgrade your plan at any time.",
      12,
      "Businesses with 10,000+ contacts can save 15% on their first 12 months.",
    ],
    ["Starter $20/mo. Get it for $5/mo for the first 6 months. Cancel anytime.", 6, "$5/mo for the first 6 months"],
    ["Pro $20/mo. Spring sale: 50% off for 3 months. Cancel anytime.", 3, "50% off for 3 months"],
  ];
  for (const [page, months, quote] of cleared) {
    it(`clears "${quote}" and adds one info note`, () => {
      const r = judge(withCommitment(months, quote), page);
      expect(r.extraction.commitment_months.value).toBeNull();
      expect(lockBlock(r)).toBeUndefined();
      const notes = r.reasons.filter((x) => x.rule === "other_catches" && /not a commitment/.test(x.message));
      expect(notes).toHaveLength(1);
      expect(notes[0].severity).toBe("info");
      expect(notes[0].message).toContain(quote);
    });
  }

  const kept: [string, number, string][] = [
    ["Smart home $45/mo. Save $100 with 36 mo. pro monitoring plan.", 36, "Save $100 with 36 mo. pro monitoring plan"],
    ["Get 20% off equipment. Requires 36-month monitoring commitment.", 36, "Get 20% off equipment. Requires 36-month monitoring commitment."],
    ["Intro price $20/mo with a 24-month agreement.", 24, "Intro price $20/mo with a 24-month agreement"],
    ["Promo: 50% off for 12 months with 24-month contract.", 24, "50% off for 12 months with 24-month contract"],
  ];
  for (const [page, months, quote] of kept) {
    it(`still blocks "${quote}"`, () => {
      const r = judge(withCommitment(months, quote), page);
      expect(r.extraction.commitment_months.value).toBe(months);
      expect(lockBlock(r)).toBeDefined();
    });
  }

  it("obligation wording directly beside a discount-only quote keeps the commitment", () => {
    const page = "Internet $20/mo. 50% off for 12 months with 24-month contract. Fees apply.";
    const r = judge(withCommitment(12, "50% off for 12 months"), page);
    expect(r.extraction.commitment_months.value).toBe(12);
    expect(lockBlock(r)).toBeDefined();
  });

  it("a discount quote can't hide a real commitment of the same length elsewhere on the page", () => {
    const filler = " Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor.".repeat(5);
    const page = `Save 15% on your first 12 months.${filler} All plans require a 12-month commitment.`;
    const r = judge(withCommitment(12, "Save 15% on your first 12 months"), page);
    expect(r.extraction.commitment_months.value).toBe(12);
    expect(lockBlock(r)).toBeDefined();
  });

  it("a discount quote that isn't on the page is not used to clear a commitment", () => {
    const r = judge(withCommitment(12, "save 15% on the first 12 months"), "Standard $20/mo. 12-month term.");
    expect(r.extraction.commitment_months.value).toBe(12);
  });

  it("an early termination fee keeps the commitment", () => {
    const page = "Save 15% on your first 12 months. Early termination fee $200.";
    const ex = { ...withCommitment(12, "Save 15% on your first 12 months"), early_termination_fee: ev(200, "Early termination fee $200") };
    const r = judge(ex, page);
    expect(r.extraction.commitment_months.value).toBe(12);
  });
});
