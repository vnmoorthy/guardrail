import { describe, expect, it } from "vitest";
import { judge, SAVED_EXTRACTIONS } from "../src/components/rules/preview";
import { summarySentence } from "../src/components/rules/summary";
import { DEFAULT_RULES } from "../src/lib/store";

const byId = (id: string) => {
  const s = SAVED_EXTRACTIONS.find((x) => x.id.includes(id));
  if (!s) throw new Error(`no saved extraction for ${id}`);
  return s;
};

describe("rules preview on saved extractions", () => {
  it("has the three examples and reproduces their recorded verdicts under the default rules", () => {
    expect(SAVED_EXTRACTIONS).toHaveLength(3);
    for (const s of SAVED_EXTRACTIONS) {
      expect(judge(s, DEFAULT_RULES).decision).toBe(s.decisionUnderDefaults);
    }
    expect(judge(byId("adt"), DEFAULT_RULES).decision).toBe("BLOCK");
    expect(judge(byId("coursera"), DEFAULT_RULES).decision).toBe("ASK");
    expect(judge(byId("pragprog"), DEFAULT_RULES).decision).toBe("ALLOW");
  });

  it("follows unsaved edits: a $20 limit blocks the $39.99 ebook", () => {
    const r = judge(byId("pragprog"), { ...DEFAULT_RULES, monthly_budget_usd: 20 });
    expect(r.decision).toBe("BLOCK");
  });

  it("relaxed rules let the trial through while the ADT lock-in stays blocked", () => {
    const relaxed = {
      monthly_budget_usd: 250,
      allow_subscriptions: "allow" as const,
      max_commitment_months: 12,
      block_if_early_termination_fee: false,
      max_added_fees_percent: 15,
      require_trial_reminder: false,
    };
    expect(judge(byId("coursera"), relaxed).decision).toBe("ALLOW");
    expect(judge(byId("adt"), relaxed).decision).toBe("BLOCK");
  });

  it("keeps an evidence warning even when the rules would allow", () => {
    const s = {
      ...byId("pragprog"),
      fixedReasons: [{ rule: "evidence", severity: "ask" as const, message: "x", evidence: null }],
    };
    expect(judge(s, DEFAULT_RULES).decision).toBe("ASK");
  });
});

describe("rules summary sentence", () => {
  it("reads the default rules in plain words", () => {
    expect(summarySentence(DEFAULT_RULES)).toBe(
      "Guardrail will block anything over $100 (or over $100 a month for a subscription), ask me before any subscription, only accept plans I can cancel any month, block early-cancellation fees, block added fees over 10% of the price and ask me before a free trial turns into a charge."
    );
  });
});
