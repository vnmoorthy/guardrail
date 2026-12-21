import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyControlsTo,
  confirmedThisMonth,
  normaliseStore,
  precheck,
  precheckReason,
  registrableDomain,
  sameLocalMonth,
  storeOfUrl,
  withStore,
} from "../src/lib/controls";
import {
  DEFAULT_RULES,
  appendLog,
  approveOverride,
  isStricterOrEqualRule,
  loadRules,
  markPurchased,
  mutateRules,
  onlyTightens,
  readLog,
  resetRules,
  trimLog,
  updateRule,
  MAX_LOG_ENTRIES,
  type LogEntry,
} from "../src/lib/store";
import type { CostSummary, Reason, Rules } from "../src/lib/types";
import { RulesSchema } from "../src/lib/types";

const prevTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  process.env.TZ = prevTz;
});
beforeEach(() => {
  process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-controls-"));
});

let n = 0;
function entry(over: Partial<LogEntry> = {}): LogEntry {
  return {
    id: `e${++n}`,
    timestamp: "2026-12-01T00:00:00.000Z",
    kind: "check",
    source: "web",
    decision: "ASK",
    site: "example.com",
    url: "https://example.com/pricing",
    intent: null,
    price_today: 10,
    recurring_price: null,
    billing_period: "one_time",
    currency: "USD",
    top_reason: null,
    latency_ms: 1,
    model: "m",
    override_of: null,
    purchased_at: null,
    ...over,
  };
}

const costs = (over: Partial<CostSummary> = {}): CostSummary => ({
  currency: "USD",
  due_today: 49.99,
  recurring: null,
  billing_period: null,
  first_year_total: 49.99,
  first_year_breakdown: null,
  ...over,
});
const rules = (over: Partial<Rules> = {}): Rules => ({ ...DEFAULT_RULES, ...over });

describe("stores", () => {
  it("takes the registrable domain", () => {
    expect(registrableDomain("shop.adt.com")).toBe("adt.com");
    expect(registrableDomain("www.example.co.uk")).toBe("example.co.uk");
    expect(registrableDomain("co.uk")).toBeNull();
    expect(registrableDomain("localhost")).toBeNull();
    expect(registrableDomain("127.0.0.1")).toBeNull();
  });
  it("does not match look-alikes", () => {
    expect(storeOfUrl("https://adt.com.evil.io/buy")).toBe("evil.io");
    expect(storeOfUrl("https://myadt.com/")).toBe("myadt.com");
    expect(storeOfUrl("https://secure.adt.com/checkout")).toBe("adt.com");
    expect(storeOfUrl("not a url")).toBeNull();
  });
  it("normalises what the user types", () => {
    expect(normaliseStore("ADT.com")).toBe("adt.com");
    expect(normaliseStore("https://shop.adt.com/plans?x=1")).toBe("adt.com");
    expect(normaliseStore("  www.Example.co.uk ")).toBe("example.co.uk");
    expect(normaliseStore("bücher.de")).toBe("xn--bcher-kva.de");
    for (const bad of ["", "adt", "co.uk", "javascript:alert(1)", "ftp://adt.com", "a b.com", "192.168.0.1"]) {
      expect(() => normaliseStore(bad), bad).toThrow();
    }
  });
  it("keeps a store on one list and caps lists at 100", () => {
    let r = withStore(rules({ trusted_stores: ["adt.com"] }), "blocked_stores", "adt.com", true);
    expect(r.blocked_stores).toEqual(["adt.com"]);
    expect(r.trusted_stores).toEqual([]);
    r = withStore(r, "blocked_stores", "adt.com", false);
    expect(r.blocked_stores).toEqual([]);
    const full = rules({ blocked_stores: Array.from({ length: 100 }, (_, i) => `s${i}.com`) });
    expect(() => withStore(full, "blocked_stores", "x.com", true)).toThrow(/up to 100/);
    expect(RulesSchema.safeParse({ ...full, blocked_stores: [...full.blocked_stores!, "x.com"] }).success).toBe(false);
  });
});

describe("rules file compatibility and strictness", () => {
  it("loads a rules file saved before the controls existed", async () => {
    mkdirSync(path.join(process.env.GUARDRAIL_HOME!, "data"), { recursive: true });
    writeFileSync(path.join(process.env.GUARDRAIL_HOME!, "data", "rules.json"), JSON.stringify(DEFAULT_RULES));
    const r = await loadRules();
    expect(r.monthly_budget_usd).toBe(100);
    expect(r.blocked_stores).toBeUndefined();
    expect(precheckReason({ url: "https://adt.com" }, "mcp", r)).toBeNull();
  });
  it("orders the new rules by strictness", () => {
    expect(isStricterOrEqualRule("monthly_total_usd", null, 100)).toBe(true);
    expect(isStricterOrEqualRule("monthly_total_usd", 100, 50)).toBe(true);
    expect(isStricterOrEqualRule("monthly_total_usd", 100, 150)).toBe(false);
    expect(isStricterOrEqualRule("monthly_total_usd", 100, null)).toBe(false);
    expect(isStricterOrEqualRule("blocked_stores", ["a.com"], ["a.com", "b.com"])).toBe(true);
    expect(isStricterOrEqualRule("blocked_stores", ["a.com"], [])).toBe(false);
    expect(isStricterOrEqualRule("trusted_stores", ["a.com"], [])).toBe(true);
    expect(isStricterOrEqualRule("trusted_stores", undefined, ["a.com"])).toBe(false);
    expect(isStricterOrEqualRule("agent_purchases_paused", false, true)).toBe(true);
    expect(isStricterOrEqualRule("agent_purchases_paused", true, false)).toBe(false);
    expect(onlyTightens(rules({ agent_purchases_paused: true }), rules())).toBe(false);
  });
  it("lets agents tighten the new rules but never loosen them", async () => {
    await updateRule("monthly_total_usd", 200, { stricterOnly: true });
    await updateRule("monthly_total_usd", 150, { stricterOnly: true });
    await expect(updateRule("monthly_total_usd", 300, { stricterOnly: true })).rejects.toThrow(/stricter/);
    await expect(updateRule("monthly_total_usd", null, { stricterOnly: true })).rejects.toThrow(/stricter/);
    await updateRule("blocked_stores", ["adt.com"], { stricterOnly: true });
    await expect(updateRule("blocked_stores", [], { stricterOnly: true })).rejects.toThrow(/stricter/);
    await expect(updateRule("trusted_stores", ["adt.com"], { stricterOnly: true })).rejects.toThrow(/stricter/);
    await updateRule("agent_purchases_paused", true, { stricterOnly: true });
    await expect(updateRule("agent_purchases_paused", false, { stricterOnly: true })).rejects.toThrow(/stricter/);
    await expect(updateRule("blocked_stores", ["NOT A DOMAIN"])).rejects.toThrow(/Invalid/);
  });
  it("reset returns to a clean state: un-paused, no store lists, no monthly total", async () => {
    await mutateRules((r) => ({
      ...r,
      monthly_budget_usd: 5,
      blocked_stores: ["adt.com"],
      trusted_stores: ["pragprog.com"],
      agent_purchases_paused: true,
      monthly_total_usd: 50,
    }));
    const r = await resetRules();
    expect(r.monthly_budget_usd).toBe(DEFAULT_RULES.monthly_budget_usd);
    expect(r.blocked_stores ?? []).toEqual([]);
    expect(r.trusted_stores ?? []).toEqual([]);
    expect(r.agent_purchases_paused ?? false).toBe(false);
    expect(r.monthly_total_usd ?? null).toBeNull();
    expect(await loadRules()).toEqual(r);
  });
  it("agents can't reset: no MCP tool for it, and updates from agents only tighten", async () => {
    const server = readFileSync(path.join(process.cwd(), "mcp", "server.ts"), "utf8");
    expect(server).not.toMatch(/resetRules|rules\/reset/);
    await updateRule("agent_purchases_paused", true, { stricterOnly: true });
    await expect(updateRule("agent_purchases_paused", false, { stricterOnly: true })).rejects.toThrow(/stricter/);
  });
});

describe("confirmed purchases this month (local time)", () => {
  it("uses the local calendar month, not UTC", () => {
    // 07:30 UTC on Dec 1 is 23:30 on Nov 30 in Los Angeles.
    expect(sameLocalMonth(new Date("2026-12-01T07:30:00Z"), new Date("2026-11-15T12:00:00Z"))).toBe(true);
    expect(sameLocalMonth(new Date("2026-12-01T08:30:00Z"), new Date("2026-11-15T12:00:00Z"))).toBe(false);
    expect(sameLocalMonth(new Date("2026-01-10T12:00:00Z"), new Date("2025-01-10T12:00:00Z"))).toBe(false);
  });
  it("adds USD only and lists the rest", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const log = [
      entry({ purchased_at: "2026-12-03T12:00:00Z", price_today: 50 }),
      entry({ purchased_at: "2026-12-05T12:00:00Z", price_today: null, recurring_price: 32 }),
      entry({ purchased_at: "2026-12-06T12:00:00Z", price_today: 20, currency: "EUR" }),
      entry({ purchased_at: "2026-12-01T07:00:00Z", price_today: 999 }), // Nov 30 local
      entry({ price_today: 500 }), // checked, never confirmed
      entry({ kind: "override", purchased_at: "2026-12-07T12:00:00Z", price_today: 77 }),
    ];
    const m = confirmedThisMonth(log, now);
    expect(m.usd).toBe(82);
    expect(m.count).toBe(3);
    expect(m.not_added).toEqual([expect.objectContaining({ amount: 20, currency: "EUR" })]);
  });
});

describe("applyControlsTo", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const confirmed82 = [
    entry({ purchased_at: "2026-12-03T12:00:00Z", price_today: 82, site: "other.com", url: "https://other.com/x" }),
  ];
  const base = { decision: "ALLOW" as const, reasons: [] as Reason[], costs: costs(), url: "https://shop.example.com/buy" };

  it("is off by default", () => {
    expect(applyControlsTo(base, rules(), confirmed82, now)).toEqual({ decision: "ALLOW", reasons: [] });
  });
  it("blocks over the monthly total with a plain reason", () => {
    const out = applyControlsTo(base, rules({ monthly_total_usd: 100 }), confirmed82, now);
    expect(out.decision).toBe("BLOCK");
    expect(out.reasons[0].message).toBe(
      "You've confirmed $82.00 this month; this would make it $131.99, over your $100 total."
    );
    expect(out.reasons[0].message).not.toMatch(/spent|saved/i);
  });
  it("allows up to the total exactly, ignores last month and other currencies", () => {
    const at = applyControlsTo({ ...base, costs: costs({ due_today: 18 }) }, rules({ monthly_total_usd: 100 }), confirmed82, now);
    expect(at.decision).toBe("ALLOW");
    const nextMonth = applyControlsTo(base, rules({ monthly_total_usd: 100 }), confirmed82, new Date("2027-01-01T09:00:00Z"));
    expect(nextMonth.decision).toBe("ALLOW");
    const eur = applyControlsTo({ ...base, costs: costs({ currency: "EUR" }) }, rules({ monthly_total_usd: 100 }), confirmed82, now);
    expect(eur.reasons.some((r) => r.rule === "monthly_total_usd")).toBe(false);
  });
  it("turns ask-before-subscribing into a note for a trusted store, nothing else", () => {
    const sub: Reason = {
      rule: "allow_subscriptions",
      severity: "ask",
      message: "This is a recurring subscription (monthly billing) at $9.99 — your rules say to ask before subscribing.",
      evidence: "$9.99/mo",
    };
    const fee: Reason = { rule: "block_if_early_termination_fee", severity: "block", message: "fee", evidence: null };
    const trusted = rules({ trusted_stores: ["example.com"] });
    const a = applyControlsTo({ ...base, decision: "ASK", reasons: [sub] }, trusted, [], now);
    expect(a.decision).toBe("ALLOW");
    expect(a.reasons[0]).toMatchObject({ severity: "info", evidence: "$9.99/mo" });
    expect(a.reasons[0].message).toMatch(/You trust example\.com/);
    const b = applyControlsTo({ ...base, decision: "BLOCK", reasons: [sub, fee] }, trusted, [], now);
    expect(b.decision).toBe("BLOCK");
    const lookalike = applyControlsTo(
      { ...base, decision: "ASK", reasons: [sub], url: "https://example.com.evil.io/" },
      trusted,
      [],
      now
    );
    expect(lookalike.decision).toBe("ASK");
  });
  it("blocks a blocked store (look-alikes excluded)", () => {
    const blocked = rules({ blocked_stores: ["example.com"] });
    expect(applyControlsTo(base, blocked, [], now).decision).toBe("BLOCK");
    expect(applyControlsTo({ ...base, url: "https://example.com.evil.io/" }, blocked, [], now).decision).toBe("ALLOW");
  });
  it("asks when the same store was confirmed in the last 30 days", () => {
    const log = [entry({ purchased_at: "2026-12-10T20:00:00Z", price_today: 49.99, url: "https://www.example.com/a" })];
    const out = applyControlsTo(base, rules(), log, now);
    expect(out.decision).toBe("ASK");
    expect(out.reasons[0]).toMatchObject({ rule: "bought_before", severity: "ask" });
    expect(out.reasons[0].message).toContain("Dec 10, 2026 for $49.99");
  });
  it("asks when the price is higher than last time, even long ago", () => {
    const log = [entry({ purchased_at: "2026-06-01T20:00:00Z", price_today: 39.99 })];
    const out = applyControlsTo(base, rules(), log, now);
    expect(out.decision).toBe("ASK");
    expect(out.reasons[0].message).toMatch(/Jun 1, 2026 for \$39\.99.*This costs \$49\.99, more than last time/);
    expect(applyControlsTo({ ...base, costs: costs({ due_today: 30 }) }, rules(), log, now).reasons).toEqual([]);
  });
});

describe("precheck: paused agents and blocked stores, no model call", () => {
  it("blocks every agent check while paused, not web checks", () => {
    const paused = rules({ agent_purchases_paused: true });
    expect(precheckReason({ url: "https://a.com" }, "mcp", paused)?.message).toMatch(/^You've paused agent purchases/);
    expect(precheckReason({}, "mcp", paused)?.severity).toBe("block");
    expect(precheckReason({ url: "https://a.com" }, "web", paused)).toBeNull();
  });
  it("logs a BLOCK without calling the model", async () => {
    await mutateRules((r) => ({ ...r, blocked_stores: ["adt.com"] }));
    delete process.env.FIREWORKS_API_KEY; // would throw if the model were reached
    const res = await precheck({ url: "https://secure.adt.com/buy?email=x@y.z", intent: "alarm" }, { source: "web" });
    expect(res?.decision).toBe("BLOCK");
    expect(res?.llm_latency_ms).toBe(0);
    const log = await readLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ decision: "BLOCK", url: "https://secure.adt.com/buy", site: "secure.adt.com" });
    expect(await precheck({ url: "https://adt.com.evil.io/" }, { source: "web" })).toBeNull();
  });
});

describe("I bought this", () => {
  it("marks and undoes a check, never an override", async () => {
    const check = await appendLog({ ...entry({ decision: "BLOCK" }), id: undefined, timestamp: undefined } as never);
    const marked = await markPurchased(check.id, true, new Date("2026-12-20T12:00:00Z"));
    expect(marked.purchased_at).toBe("2026-12-20T12:00:00.000Z");
    const override = await approveOverride(check.id, "web");
    expect(override.purchased_at).toBeNull();
    await expect(markPurchased(override.id, true)).rejects.toThrow(/isn't in the activity log/);
    expect((await markPurchased(check.id, false)).purchased_at).toBeNull();
    expect(confirmedThisMonth(await readLog()).count).toBe(0);
  });
  it("keeps recent confirmed purchases when the log is trimmed", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const old = entry({ purchased_at: "2026-12-01T12:00:00Z" });
    const log = [old, ...Array.from({ length: MAX_LOG_ENTRIES + 5 }, () => entry())];
    const trimmed = trimLog(log, now);
    expect(trimmed).toHaveLength(MAX_LOG_ENTRIES);
    expect(trimmed[0]).toBe(old);
  });
});
