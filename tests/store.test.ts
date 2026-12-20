import { mkdtempSync } from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  appendLog,
  approveOverride,
  clearLog,
  loadRules,
  readLog,
  resetRules,
  updateRule,
} from "../src/lib/store";

const entry = (decision: "ALLOW" | "ASK" | "BLOCK") => ({
  kind: "check" as const,
  source: "web" as const,
  decision,
  site: "example.com",
  url: "https://example.com/pricing",
  intent: "buy a plan",
  price_today: 10,
  recurring_price: null,
  billing_period: "one_time",
  top_reason: null,
  latency_ms: 812,
  model: "test-model",
  override_of: null,
});

beforeEach(() => {
  process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-test-"));
});

describe("rules store", () => {
  it("returns defaults when no rules file exists", async () => {
    expect(await loadRules()).toEqual(DEFAULT_RULES);
  });
  it("updates one rule and validates it", async () => {
    expect((await updateRule("monthly_budget_usd", 250)).monthly_budget_usd).toBe(250);
    expect((await loadRules()).monthly_budget_usd).toBe(250);
    await expect(updateRule("monthly_budget_usd", -1)).rejects.toThrow(/Invalid value/);
    await expect(updateRule("nonsense", 1)).rejects.toThrow(/Unknown rule/);
  });
  it("resets to defaults", async () => {
    await updateRule("allow_subscriptions", "block");
    expect(await resetRules()).toEqual(DEFAULT_RULES);
  });
});

describe("activity log", () => {
  it("appends, reads and clears", async () => {
    const a = await appendLog(entry("ALLOW"));
    expect(a.id).toMatch(/[0-9a-f-]{36}/);
    expect(await readLog()).toHaveLength(1);
    await clearLog();
    expect(await readLog()).toEqual([]);
  });
  it("survives concurrent writes without losing entries", async () => {
    await Promise.all(Array.from({ length: 20 }, () => appendLog(entry("ASK"))));
    expect(await readLog()).toHaveLength(20);
  });
  it("records an approve-anyway override once, only for ASK/BLOCK checks", async () => {
    const blocked = await appendLog(entry("BLOCK"));
    const o1 = await approveOverride(blocked.id, "extension");
    expect(o1).toMatchObject({ kind: "override", override_of: blocked.id, source: "extension", decision: "BLOCK" });
    const o2 = await approveOverride(blocked.id, "web");
    expect(o2.id).toBe(o1.id);
    const allowed = await appendLog(entry("ALLOW"));
    await expect(approveOverride(allowed.id, "web")).rejects.toThrow(/already allowed/);
    await expect(approveOverride("missing", "web")).rejects.toThrow(/isn't in the activity log/);
  });
});
