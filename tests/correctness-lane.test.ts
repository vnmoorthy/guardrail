/**
 * Correctness lane from the code review: each case is a page that must not
 * slip through. Doubt ends in ASK or BLOCK.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { ev, extraction, rules } from "./fixtures";
import { applyEvidenceCheck } from "../src/lib/check";
import { mergeStoreListValue, precheck } from "../src/lib/controls";
import { normaliseExtraction } from "../src/lib/evidence";
import { computeCosts, evaluate } from "../src/lib/rules-engine";
import {
  appendLog,
  loadRules,
  markDeclined,
  markPurchased,
  mutateRules,
  resetRules,
  saveRules,
  DEFAULT_RULES,
} from "../src/lib/store";
import type { Extraction } from "../src/lib/types";

function judge(ex: Extraction, page: string, over: Parameters<typeof rules>[0] = {}) {
  const r = applyEvidenceCheck(normaliseExtraction(ex, page), page, rules(over));
  return { ...r, costs: computeCosts(r.extraction) };
}

describe("1. free trial, then a big annual charge", () => {
  const page = "7-day free trial, then $2,400 per year.";
  const ex = () =>
    extraction({
      price_today: ev(0, "7-day free trial"),
      recurring_price: ev(2400, "then $2,400 per year"),
      billing_period: ev("annual" as const, "then $2,400 per year"),
      trial_days: ev(7, "7-day free trial"),
      trial_converts_on_or_after: ev("after 7 days", "7-day free trial, then $2,400 per year"),
    });
  it.each(["ask", "allow"] as const)("blocks under a 100-dollar limit (subscriptions: %s)", (subs) => {
    const r = judge(ex(), page, { allow_subscriptions: subs, monthly_budget_usd: 100 });
    expect(r.decision).toBe("BLOCK");
    const b = r.reasons.find((x) => x.rule === "monthly_budget_usd" && x.severity === "block");
    expect(b?.message).toMatch(/2,?400/);
  });
  it("a small charge after the trial stays within the limit", () => {
    const small = extraction({
      price_today: ev(0, "7-day free trial"),
      recurring_price: ev(60, "then $60 per year"),
      billing_period: ev("annual" as const, "then $60 per year"),
      trial_days: ev(7, "7-day free trial"),
    });
    const r = evaluate(small, rules({ allow_subscriptions: "allow" }));
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd")).toBe(false);
  });
});

describe("2. per-month price billed annually with no yearly total", () => {
  it("blocks $499/month billed annually under a $100 limit", () => {
    const q = "$499/month, billed annually";
    const ex = extraction({
      recurring_price: ev(499, q),
      billing_period: ev("monthly" as const, q),
      upfront_months: ev(12, q),
    });
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }));
    expect(r.decision).toBe("BLOCK");
    const b = r.reasons.find((x) => x.rule === "monthly_budget_usd");
    expect(b?.message).toMatch(/up front/);
  });
});

describe("3. metered detection", () => {
  it("an unlimited plan with a per-GB extra is a fixed $120/month subscription", () => {
    const page = "Unlimited plan $120/month, extra data $15 per GB";
    const ex = extraction({
      recurring_price: ev(120, "Unlimited plan $120/month"),
      billing_period: ev("monthly" as const, "Unlimited plan $120/month"),
    });
    const out = normaliseExtraction(ex, page);
    expect(out.usage_based?.value).not.toBe(true);
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.costs.recurring).toBe(120);
    expect(r.decision).toBe("BLOCK");
  });
  it("a model's usage_based flag never clears a fixed recurring price", () => {
    const page = "Unlimited plan $120/month, extra data $15 per GB";
    const ex = extraction({
      recurring_price: ev(120, "Unlimited plan $120/month"),
      billing_period: ev("monthly" as const, "Unlimited plan $120/month"),
      usage_based: ev(true, "extra data $15 per GB"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.costs.recurring).toBe(120);
    expect(r.decision).toBe("BLOCK");
  });
  it("DigitalOcean's '$0.00595 $4.00' with per-second billing stays usage-based", () => {
    const q = "$0.00595 $4.00";
    const page = "We're moving to per-second billing. Basic Droplet $0.00595 $4.00";
    const ex = extraction({ price_today: ev(4, q), recurring_price: ev(4, q), billing_period: ev("monthly" as const, q) });
    expect(normaliseExtraction(ex, page).usage_based?.value).toBe(true);
  });
});

describe("5. max_price_usd and the recurring charge", () => {
  it("applies to the recurring charge when there is no price today", () => {
    const ex = extraction({ recurring_price: ev(50, "$50/month"), billing_period: ev("monthly" as const, "$50/month") });
    const r = evaluate(ex, rules({ allow_subscriptions: "allow" }), { max_price_usd: 20 });
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.some((x) => x.rule === "max_price_usd" && /50/.test(x.message))).toBe(true);
  });
});

describe("store", () => {
  beforeEach(() => {
    process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-lane-"));
  });
  const saved = () => path.join(process.env.GUARDRAIL_HOME!, "data", "rules.json");
  const breakRules = (text = "{ not json") => {
    mkdirSync(path.dirname(saved()), { recursive: true });
    writeFileSync(saved(), text);
  };

  it("4. a missing file still means defaults", async () => {
    expect(await loadRules()).toEqual(DEFAULT_RULES);
  });
  it.each([["{ not json"], [JSON.stringify({ monthly_budget_usd: -5 })]])(
    "4. an unreadable rules file is an error, never defaults (%s)",
    async (text) => {
      breakRules(text);
      await expect(loadRules()).rejects.toThrow(/saved rules can't be read/i);
    }
  );
  it("4. agent checks BLOCK when the saved rules can't be read", async () => {
    breakRules();
    const r = await precheck({ url: "https://example.com/p" }, { source: "mcp", log: false });
    expect(r?.decision).toBe("BLOCK");
    expect(r?.reasons[0].message).toMatch(/Your saved rules can't be read/);
    const web = await precheck({ pageText: "x" }, { source: "web", log: false });
    expect(web?.decision).toBe("BLOCK");
  });
  it.each([
    ["mutate", () => mutateRules((r) => ({ ...r, agent_purchases_paused: true }))],
    ["save", () => saveRules({ ...DEFAULT_RULES })],
    ["reset", () => resetRules()],
  ])("4. %s keeps a .bak copy before overwriting a broken file", async (_n, write) => {
    breakRules("{ broken");
    await write();
    expect(readFileSync(`${saved()}.bak`, "utf8")).toBe("{ broken");
    expect(() => JSON.parse(readFileSync(saved(), "utf8"))).not.toThrow();
  });
  it("4. a good file is overwritten without a .bak", async () => {
    await saveRules({ ...DEFAULT_RULES });
    await mutateRules((r) => ({ ...r, monthly_budget_usd: 50 }));
    expect(existsSync(`${saved()}.bak`)).toBe(false);
  });

  it("6. 'I bought this' clears an earlier 'Don't buy'", async () => {
    const e = await appendLog({
      kind: "check", source: "web", decision: "ASK", site: "example.com", url: null, intent: null,
      price_today: 10, recurring_price: null, billing_period: "one_time", top_reason: null,
      latency_ms: 1, model: "m", override_of: null,
    });
    await markDeclined(e.id, true);
    const bought = await markPurchased(e.id, true);
    expect(bought.purchased_at).toBeTruthy();
    expect(bought.declined_at).toBeNull();
  });
});

describe("7. update_rule store lists", () => {
  it("blocked_stores merges the given domains into the list", () => {
    expect(mergeStoreListValue("blocked_stores", ["a.com"], ["https://www.b.com/x"])).toEqual(["a.com", "b.com"]);
  });
  it("trusted_stores keeps only the given domains (removing the ones left out)", () => {
    expect(mergeStoreListValue("trusted_stores", ["a.com", "b.com"], ["a.com"])).toEqual(["a.com"]);
  });
});

describe("8. docker-compose passes TZ through", () => {
  it("sets TZ from the host with a UTC default", () => {
    const compose = readFileSync(path.join(__dirname, "..", "docker-compose.yml"), "utf8");
    expect(compose).toMatch(/TZ:\s*\$\{TZ:-UTC\}/);
  });
});
