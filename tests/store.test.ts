import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "fs";
import { spawn } from "child_process";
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
  it("saves user rules in data/rules.json and never rewrites the tracked rules.json", async () => {
    const home = process.env.GUARDRAIL_HOME!;
    const defaults = { ...DEFAULT_RULES, monthly_budget_usd: 75 };
    writeFileSync(path.join(home, "rules.json"), JSON.stringify(defaults));
    expect(await loadRules()).toEqual(defaults);
    await updateRule("max_commitment_months", 6);
    expect(JSON.parse(readFileSync(path.join(home, "rules.json"), "utf8"))).toEqual(defaults);
    expect(JSON.parse(readFileSync(path.join(home, "data", "rules.json"), "utf8")).max_commitment_months).toBe(6);
    expect(await resetRules()).toEqual(defaults);
  });
  it("lets agents tighten rules but never loosen them (F28)", async () => {
    await resetRules();
    const strict = { stricterOnly: true };
    expect((await updateRule("monthly_budget_usd", 50, strict)).monthly_budget_usd).toBe(50);
    await expect(updateRule("monthly_budget_usd", 5000, strict)).rejects.toThrow(/only make rules stricter/);
    expect((await loadRules()).monthly_budget_usd).toBe(50);
    expect((await updateRule("allow_subscriptions", "block", strict)).allow_subscriptions).toBe("block");
    await expect(updateRule("allow_subscriptions", "allow", strict)).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateRule("block_if_early_termination_fee", false, strict)).rejects.toThrow(/Rules page/);
    await expect(updateRule("max_commitment_months", 99, strict)).rejects.toThrow(/stricter/);
    await expect(updateRule("max_added_fees_percent", 100, strict)).rejects.toThrow(/stricter/);
    await expect(updateRule("require_trial_reminder", false, strict)).rejects.toThrow(/stricter/);
    // The user (web Rules page) can still loosen.
    expect((await updateRule("monthly_budget_usd", 5000)).monthly_budget_usd).toBe(5000);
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
  it("recovers from a stale lock left by a crashed process", async () => {
    const dir = path.join(process.env.GUARDRAIL_HOME!, "data");
    mkdirSync(dir, { recursive: true });
    const lock = path.join(dir, "activity_log.json.lock");
    writeFileSync(lock, "");
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    await appendLog(entry("ALLOW"));
    expect(await readLog()).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
  });
  it("does not lose entries when two processes write at once", async () => {
    const script = `import { appendLog } from "./src/lib/store.ts";
      const e = ${JSON.stringify(entry("ASK"))};
      await Promise.all(Array.from({ length: 15 }, () => appendLog(e)));`;
    const run = () =>
      new Promise<number>((resolve) => {
        const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
          cwd: path.resolve(__dirname, ".."),
          env: { ...process.env },
          stdio: "inherit",
        });
        child.on("exit", (code) => resolve(code ?? 1));
      });
    const codes = await Promise.all([run(), run(), Promise.all(Array.from({ length: 15 }, () => appendLog(entry("ASK"))))]);
    expect(codes.slice(0, 2)).toEqual([0, 0]);
    expect(await readLog()).toHaveLength(45);
  }, 30_000);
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

describe("file modes", () => {
  it("writes rules.json and activity_log.json owner-only (0600)", async () => {
    const { statSync, readdirSync } = await import("fs");
    await updateRule("monthly_budget_usd", 250);
    await appendLog(entry("BLOCK"));
    const home = process.env.GUARDRAIL_HOME as string;
    const files = readdirSync(home, { recursive: true }).map(String).filter((f) => /(?:rules|activity_log)\.json$/.test(f));
    expect(files.length).toBe(2);
    for (const f of files) expect(statSync(path.join(home, f)).mode & 0o777).toBe(0o600);
  });
});
