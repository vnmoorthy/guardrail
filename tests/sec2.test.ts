/**
 * Correctness and security lane 2: regression tests for the review findings.
 * A merchant page is hostile; uncertainty must end in ASK or BLOCK, never ALLOW.
 */
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ev, extraction, rules } from "./fixtures";

vi.mock("../src/lib/extract", async (orig) => ({
  ...(await orig<typeof import("../src/lib/extract")>()),
  fetchPage: vi.fn(),
}));
vi.mock("../src/lib/llm", () => ({ extractTerms: vi.fn() }));

import { fetchPage } from "../src/lib/extract";
import { extractTerms } from "../src/lib/llm";
import { applyEvidenceCheck, runCheck } from "../src/lib/check";
import { applyControlsTo, precheckReason, registrableDomain } from "../src/lib/controls";
import { normaliseExtraction, percentFee } from "../src/lib/evidence";
import { computeCosts, planRows } from "../src/lib/rules-engine";
import { formatResult } from "../src/lib/mcp-format";
import { mutateRules, readLog } from "../src/lib/store";
import type { CheckResult, CostSummary, Extraction, Reason } from "../src/lib/types";

/** The full deterministic path for a page: normalise → evidence check → rules. */
function judge(ex: Extraction, page: string, over: Parameters<typeof rules>[0] = {}) {
  const r = applyEvidenceCheck(normaliseExtraction(ex, page), page, rules(over));
  return { ...r, costs: computeCosts(r.extraction) };
}

const SUB_HTML = "<main>Pro plan $15/month. Cancel anytime.</main>";

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "guardrail-sec2-"));
  process.env.GUARDRAIL_HOME = home;
  process.env.FIREWORKS_API_KEY ??= "test-key";
  vi.mocked(extractTerms).mockReset();
  vi.mocked(extractTerms).mockImplementation(async () => ({
    model: "test",
    latency_ms: 1,
    extraction: extraction({
      recurring_price: ev(15, "$15/month"),
      billing_period: ev("monthly" as const, "$15/month"),
    }),
  }));
});
afterEach(async () => {
  vi.mocked(fetchPage).mockReset();
  delete process.env.GUARDRAIL_HOME;
  await fs.rm(home, { recursive: true, force: true });
});

/** A fetchPage mock that "visits" these URLs in order and returns html. */
function redirects(urls: string[], html = SUB_HTML) {
  vi.mocked(fetchPage).mockImplementation(async (_url, opts) => {
    opts?.hops?.push(...urls);
    return html;
  });
}

describe("#2 redirects", () => {
  it("BLOCKs before the model call when any hop is a blocked store", async () => {
    await mutateRules((r) => ({ ...r, blocked_stores: ["adt.com"] }));
    redirects(["https://link.example.net/x", "https://www.adt.com/pricing"]);
    const r = await runCheck({ url: "https://link.example.net/x" });
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons[0].rule).toBe("blocked_stores");
    expect(extractTerms).not.toHaveBeenCalled();
    expect(r.site).toBe("adt.com");
    expect((await readLog())[0].site).toBe("adt.com");
  });
  it("BLOCKs over MCP when a hop is blocked, even if the fetch then fails", async () => {
    await mutateRules((r) => ({ ...r, blocked_stores: ["adt.com"] }));
    vi.mocked(fetchPage).mockImplementation(async (_u, opts) => {
      opts?.hops?.push("https://short.example/x", "https://adt.com/p");
      const { GuardrailError } = await import("../src/lib/errors");
      throw new GuardrailError("fetch_failed", "refused");
    });
    const r = await runCheck({ url: "https://short.example/x", pageText: "Plan $5 one time" }, { source: "mcp" });
    expect(r.decision).toBe("BLOCK");
    expect(extractTerms).not.toHaveBeenCalled();
  });
  it("applies trust only when the FINAL host is trusted, and shows the final site", async () => {
    await mutateRules((r) => ({ ...r, trusted_stores: ["trusted.com"], allow_subscriptions: "ask" }));
    redirects(["https://trusted.com/out?to=evil", "https://evil.io/pay"]);
    const r = await runCheck({ url: "https://trusted.com/out?to=evil" });
    expect(r.decision).toBe("ASK");
    expect(r.reasons.find((x) => x.rule === "allow_subscriptions")?.severity).toBe("ask");
    expect(r.site).toBe("evil.io");
    expect(r.url).toBe("https://evil.io/pay");
    expect((await readLog())[0].site).toBe("evil.io");

    redirects(["https://go.example/x", "https://www.trusted.com/pay"]);
    const t = await runCheck({ url: "https://go.example/x" });
    expect(t.reasons.find((x) => x.rule === "allow_subscriptions")?.severity).toBe("info");
  });
});

describe("#8 registrable domains with private suffixes (tldts)", () => {
  it("treats each Shopify shop and com.co / com.pl name as its own store", () => {
    expect(registrableDomain("alice.myshopify.com")).toBe("alice.myshopify.com");
    expect(registrableDomain("myshopify.com")).toBeNull();
    expect(registrableDomain("shop.x.com.co")).toBe("x.com.co");
    expect(registrableDomain("a.b.com.pl")).toBe("b.com.pl");
    expect(registrableDomain("adt.com.evil.io")).toBe("evil.io");
  });
  const subAsk: Reason = { rule: "allow_subscriptions", severity: "ask", message: "Subscription — your rules say to ask before subscribing.", evidence: null };
  const costs: CostSummary = { currency: "USD", due_today: 5, recurring: 5, billing_period: "monthly", first_year_total: 60, first_year_breakdown: null };
  const run = (url: string, over: Parameters<typeof rules>[0]) =>
    applyControlsTo({ decision: "ASK", reasons: [subAsk], costs, url }, rules(over), []);
  it("trusting alice.myshopify.com does not trust bob.myshopify.com", () => {
    expect(run("https://bob.myshopify.com/c", { trusted_stores: ["alice.myshopify.com"] }).decision).toBe("ASK");
    expect(run("https://alice.myshopify.com/c", { trusted_stores: ["alice.myshopify.com"] }).decision).toBe("ALLOW");
  });
  it("an old saved bare suffix stops matching for trust but keeps blocking", () => {
    expect(run("https://bob.myshopify.com/c", { trusted_stores: ["myshopify.com"] }).decision).toBe("ASK");
    expect(precheckReason({ url: "https://bob.myshopify.com/c" }, "web", rules({ blocked_stores: ["myshopify.com"] }))?.rule).toBe(
      "blocked_stores"
    );
    expect(run("https://bob.myshopify.com/c", { blocked_stores: ["myshopify.com"] }).decision).toBe("BLOCK");
  });
});

describe("#3 top-up that renews", () => {
  const q = "Credit Pack Pro $19.99/month, renews automatically";
  it("is never rewritten to one-time when its quote shows a per-period price", () => {
    const ex = extraction({ recurring_price: ev(19.99, q), price_today: ev(19.99, q), billing_period: ev("monthly" as const, q) });
    const r = judge(ex, `<p>${q}</p>`, { allow_subscriptions: "block" });
    expect(r.extraction.billing_period.value).toBe("monthly");
    expect(r.decision).toBe("BLOCK");
  });
  it("is never rewritten when the page sentence for that price renews, or auto_renew is true", () => {
    const page = `Credit Pack Pro $19.99. ${q}`;
    const ex = extraction({ recurring_price: ev(19.99, "Credit Pack Pro $19.99"), billing_period: ev("other" as const, "Credit Pack Pro $19.99") });
    expect(judge(ex, page, { allow_subscriptions: "block" }).decision).toBe("BLOCK");
    const ex2 = extraction({
      recurring_price: ev(19.99, "Credit Pack Pro $19.99"),
      billing_period: ev("other" as const, "Credit Pack Pro $19.99"),
      auto_renew: ev(true, "Credit Pack Pro $19.99"),
    });
    expect(judge(ex2, "Credit Pack Pro $19.99", { allow_subscriptions: "block" }).decision).toBe("BLOCK");
  });
  it("a plain one-off credit pack is still one-time", () => {
    const qq = "One-off credit pack $10";
    const ex = extraction({ recurring_price: ev(10, qq), billing_period: ev("other" as const, qq) });
    expect(judge(ex, qq, { allow_subscriptions: "block" }).decision).toBe("ALLOW");
  });
});

describe("#4 percentage fees", () => {
  const fee = { name: "Booking fee", amount: null, percent: 25, quote: "25% booking fee added at checkout" };
  const page = "Tickets $80. 25% booking fee added at checkout.";
  const ex = () => extraction({ price_today: ev(80, "Tickets $80"), billing_period: ev("one_time" as const, "Tickets $80"), added_fees: [fee] });
  it("compares the percent with max_added_fees_percent", () => {
    const r = judge(ex(), page, { max_added_fees_percent: 10 });
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.find((x) => x.rule === "max_added_fees_percent")?.message).toMatch(/25/);
  });
  it("includes it in the totals as an estimate", () => {
    const r = judge(ex(), page);
    expect(r.costs.first_year_total).toBe(100);
    expect(r.costs.first_year_breakdown).toMatch(/25%/);
  });
  it("keeps an explicit dollar amount next to the percent", () => {
    expect(percentFee({ name: "Booking fee", amount: 20, percent: 25, quote: "25% booking fee ($20.00)" }).amount).toBe(20);
  });
  it("a percentage of the user's own sales is a note, not a checkout fee", () => {
    const sq = extraction({
      price_today: ev(228, "$228 billed annually"),
      recurring_price: ev(228, "$228 billed annually"),
      billing_period: ev("annual" as const, "$228 billed annually"),
      added_fees: [{ name: "Transaction fee", amount: null, percent: 2, quote: "2% online store transaction fee" }],
    });
    const r = judge(sq, "$228 billed annually. 2% online store transaction fee", { monthly_budget_usd: 500, allow_subscriptions: "allow" });
    expect(r.decision).toBe("ALLOW");
    expect(r.costs.first_year_total).toBe(228);
  });
});

describe("#5 intro price", () => {
  const q = "$1 today, then $2,400 per year";
  it("compares the limit with the next regular charge and shows the renewal", () => {
    const ex = extraction({ price_today: ev(1, q), recurring_price: ev(2400, q), billing_period: ev("annual" as const, q) });
    const r = judge(ex, q, { allow_subscriptions: "allow" });
    expect(r.decision).toBe("BLOCK");
    expect(r.reasons.some((x) => x.rule === "monthly_budget_usd" && /2,?400/.test(x.message))).toBe(true);
    expect(r.costs.first_year_total).toBe(2401);
    expect(r.costs.first_year_breakdown).toMatch(/2,?400\.00/);
  });
  it("a prepaid year paid today stays a single yearly amount", () => {
    const qq = "$228 billed annually";
    const ex = extraction({ price_today: ev(228, qq), recurring_price: ev(228, qq), billing_period: ev("annual" as const, qq) });
    expect(judge(ex, qq, { monthly_budget_usd: 500, allow_subscriptions: "allow" }).costs.first_year_total).toBe(228);
  });
});

describe("#6 a short term that renews at a different price", () => {
  const term = "Cost for 6 months: $71.94";
  const ex = () =>
    extraction({ price_today: ev(71.94, term), recurring_price: ev(71.94, term), billing_period: ev("semiannual" as const, term) });
  it("uses the stated renewal price", () => {
    const r = judge(ex(), `${term}, then renews to monthly plan at $12.99/month`, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(149.88);
    expect(r.costs.first_year_breakdown).toMatch(/12\.99/);
  });
  it("says the renewal price isn't shown and calls the total a minimum", () => {
    const r = judge(ex(), `${term}.`, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(71.94);
    expect(r.costs.first_year_is_minimum).toBe(true);
    expect(r.costs.first_year_breakdown).toMatch(/renewal price not shown/);
  });
  it("a regular 'every 6 months' price still repeats", () => {
    const qq = "$30 every 6 months";
    const r = judge(extraction({ recurring_price: ev(30, qq), billing_period: ev("semiannual" as const, qq) }), qq, { allow_subscriptions: "allow" });
    expect(r.costs.first_year_total).toBe(60);
  });
});

describe("#7 per-second / usage pricing", () => {
  it("DigitalOcean-style '$0.00595 $4.00' is not due today", () => {
    const q = "$0.00595 $4.00";
    const page = "We're moving to per-second billing. Basic Droplet $0.00595 $4.00";
    const ex = extraction({ price_today: ev(4, q), recurring_price: ev(4, q), billing_period: ev("monthly" as const, q) });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.costs.due_today).toBeNull();
    expect(r.decision).not.toBe("ALLOW");
  });
});

describe("#9 softening values need a verified quote", () => {
  it("usage_based with a quote not on the page doesn't drop the price", () => {
    const page = "Enterprise $500/month";
    const ex = extraction({
      recurring_price: ev(500, "$500/month"),
      billing_period: ev("monthly" as const, "$500/month"),
      usage_based: ev(true, "billed per second"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.decision).toBe("BLOCK");
    expect(r.costs.recurring).toBe(500);
  });
  it("'no card required' with an unverified quote doesn't soften the trial", () => {
    const page = "7-day free trial, then $9/month";
    const ex = extraction({
      price_today: ev(0, "free trial"),
      recurring_price: ev(9, "$9/month"),
      billing_period: ev("monthly" as const, "$9/month"),
      trial_converts_on_or_after: ev("after 7 days", "7-day free trial, then $9/month"),
      trial_days: ev(7, "7-day free trial"),
      trial_requires_card: ev(false, "No credit card required"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow" });
    expect(r.reasons.find((x) => x.rule === "require_trial_reminder")?.severity).toBe("ask");
    expect(r.costs.first_year_total).not.toBe(0);
  });
  it("a top-up word in an unverified quote doesn't make a subscription one-time", () => {
    const page = "Pro $20 per month";
    const ex = extraction({ recurring_price: ev(20, "Pro $20"), billing_period: ev("monthly" as const, "one-off top-up") });
    expect(judge(ex, page, { allow_subscriptions: "block" }).decision).toBe("BLOCK");
  });
  it("an up-front term with an unverified quote isn't treated as prepaid", () => {
    const page = "Pro $20/month. 12-month commitment.";
    const ex = extraction({
      recurring_price: ev(20, "$20/month"),
      billing_period: ev("monthly" as const, "$20/month"),
      commitment_months: ev(12, "12-month commitment"),
      upfront_months: ev(12, "billed 12 months up front"),
    });
    const r = judge(ex, page, { allow_subscriptions: "allow", max_commitment_months: 1 });
    expect(r.reasons.some((x) => x.rule === "max_commitment_months")).toBe(true);
  });
});

describe("#11 MCP check_purchase output", () => {
  const base: CheckResult = {
    id: "x",
    decision: "ASK",
    reasons: [{ rule: "allow_subscriptions", severity: "ask", message: "Subscription", evidence: "$9\n/month" }],
    extraction: extraction(),
    costs: { currency: "USD", due_today: 9, recurring: 9, billing_period: "monthly", first_year_total: 108, first_year_breakdown: null },
    latency_ms: 1,
    llm_latency_ms: 1,
    model: "m",
    text_trimmed: false,
    exit: { refund: { text: "14 days.", quote: "14-day\n\n  refund" }, cancel: null, early_exit: null },
    plans: planRows(
      extraction({
        plans: [
          { name: "Monthly", price: 9, period: "monthly", quote: "Monthly $9" },
          { name: "Annual", price: 90, period: "annual", quote: "Annual $90" },
        ],
      })
    ),
  };
  it("prints the exit terms and the cheapest-over-a-year plan, page quotes marked untrusted on one line", () => {
    const t = formatResult(base);
    expect(t).toMatch(/How do I get out\?/);
    expect(t).toContain('"14-day refund"');
    expect(t).toMatch(/Cheapest over a year: Annual/);
    expect(t).toMatch(/untrusted text copied from the page/);
    expect(t).toContain('"$9 /month"');
  });
  it("marks page quotes untrusted even when only the exit terms have one", () => {
    const t = formatResult({ ...base, reasons: [] });
    expect(t).toMatch(/untrusted text copied from the page/);
  });
});
