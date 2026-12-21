import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ev, extraction, rules } from "./fixtures";
import { applyEvidenceCheck } from "../src/lib/check";
import { FEE_NOT_STATED, fixExitWording, normaliseExtraction } from "../src/lib/evidence";
import { computeCosts, exitTerms, planRows } from "../src/lib/rules-engine";
import type { Extraction } from "../src/lib/types";

const PAGE = readFileSync("examples/01-annual-contract-adt-monitoring.txt", "utf8")
  .split("\n")
  .filter((l) => !l.startsWith("#"))
  .join("\n")
  .trim();
const REQ = "Req. min $599 pro installed system purchase and 36 mo. pro monitoring plan at $59.99/mo.";

function judge(ex: Extraction, page = PAGE) {
  if (process.env.DBG) console.log(JSON.stringify(applyEvidenceCheck(normaliseExtraction(ex, page), page, rules()), null, 1).slice(0, 2500));
  const r = applyEvidenceCheck(normaliseExtraction(ex, page), page, rules());
  return { ...r, costs: computeCosts(r.extraction), exit: exitTerms(r.extraction), plans: planRows(r.extraction) };
}

const base = (over: Partial<Extraction> = {}) =>
  extraction({
    recurring_price: ev(49.99, "Pro Monitoring starts at $49.99 for Pro Install."),
    billing_period: ev("monthly" as const, "Pro Monitoring starts at $49.99 for Pro Install."),
    commitment_months: ev(36, REQ),
    plans: [
      { name: "Pro Monitoring (Pro Install)", price: 49.99, period: "monthly", quote: "Pro Monitoring starts at $49.99 for Pro Install." },
      { name: "Google Nest Cams offer", price: 59.99, period: "monthly", quote: REQ },
    ],
    ...over,
  });

describe("ADT: the $599 required purchase reads the same either way", () => {
  const asToday = judge(base({ price_today: ev(599, REQ) }));
  const asFee = judge(
    base({ price_today: { value: null, quote: null }, added_fees: [{ name: "Pro installed system purchase", amount: 599, quote: REQ }] })
  );
  const asFeeTodayMonthly = judge(
    base({ price_today: ev(49.99, "Pro Monitoring starts at $49.99 for Pro Install."), added_fees: [{ name: "Pro installed system purchase", amount: 599, quote: REQ }] })
  );

  for (const [label, r] of [["price today", asToday], ["added purchase", asFee], ["added purchase + today monthly", asFeeTodayMonthly]] as const) {
    it(`${label}: due today $599, first year $1,198.88, same breakdown, spending-limit reason`, () => {
      expect(r.costs.due_today).toBe(599);
      expect(r.costs.first_year_total).toBe(1198.88);
      expect(r.costs.first_year_breakdown).toBe("$599.00 required purchase today + 12 × $49.99");
      expect(r.decision).toBe("BLOCK");
      expect(r.reasons.map((x) => x.rule)).toContain("monthly_budget_usd");
    });
    it(`${label}: the priced plan's row includes the purchase and no row is called cheapest`, () => {
      const pro = r.plans.find((p) => p.price === 49.99);
      expect(pro?.first_year).toBe(1198.88);
      expect(r.plans.some((p) => p.cheapest)).toBe(false);
    });
  }

  it("an intro price is still the first month, not a required purchase", () => {
    const r = judge(extraction({ price_today: ev(1, "$1 for your first month"), recurring_price: ev(10, "then $10/month"), billing_period: ev("monthly" as const, "then $10/month") }), "$1 for your first month then $10/month");
    expect(r.costs.first_year_total).toBe(111);
  });
});

describe("ADT: early-cancellation fee", () => {
  it("a verified quote with a null value counts as a fee", () => {
    const r = judge(base({ price_today: ev(599, REQ), early_termination_fee: { value: null, quote: "Early cancel fees apply" } }));
    expect(r.extraction.early_termination_fee.value).toBe(FEE_NOT_STATED);
    expect(r.reasons.map((x) => x.rule)).toContain("block_if_early_termination_fee");
    expect(r.exit.early_exit?.text).toBe("There is a fee for cancelling early.");
  });
  it("with nothing from the model, the page's own sentence is used", () => {
    const r = judge(base({ price_today: ev(599, REQ) }));
    expect(r.extraction.early_termination_fee).toEqual({ value: FEE_NOT_STATED, quote: "Early cancel fees apply." });
  });
  it("not without a lock-in longer than a month", () => {
    const ex = fixExitWording(extraction({ commitment_months: ev(1, "month to month") }), "Early cancel fees apply.");
    expect(ex.early_termination_fee.value).toBeNull();
  });
  it("a quote not on the page does not count", () => {
    const ex = fixExitWording(extraction({ early_termination_fee: { value: null, quote: "Early termination fees apply" } }), "Nothing here.");
    expect(ex.early_termination_fee.value).toBeNull();
  });
  for (const q of ["No early termination fee", "No cancellation fees", "Cancel anytime without early termination fees"]) {
    it(`negated: "${q}"`, () => {
      const ex = fixExitWording(extraction({ commitment_months: ev(12, "12 months"), early_termination_fee: { value: null, quote: q } }), q);
      expect(ex.early_termination_fee.value).toBeNull();
      const ex2 = fixExitWording(extraction({ commitment_months: ev(12, "12 months") }), `${q} apply.`);
      expect(ex2.early_termination_fee.value).toBeNull();
    });
  }
});

describe("ADT: cancel method needs a quote about cancelling", () => {
  for (const q of ["Must call to claim offer.", "Contact an ADT agent for more details at (844) 397-8204"]) {
    it(`"${q}" is not a cancel method`, () => {
      const r = judge(base({ price_today: ev(599, REQ), cancel_method: ev("phone" as const, q) }));
      expect(r.extraction.cancel_method.value).toBeNull();
      expect(r.exit.cancel).toBeNull();
      expect(r.reasons.map((x) => x.rule)).not.toContain("cancel_method");
    });
  }
  it("a real cancellation quote is kept", () => {
    const ex = fixExitWording(extraction({ cancel_method: ev("phone" as const, "To cancel, call us at 1-800-555-0100") }));
    expect(ex.cancel_method.value).toBe("phone");
  });
});
