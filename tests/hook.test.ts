import { spawnSync } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { fileURLToPath } from "url";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOOK = path.join(ROOT, "hooks", "guardrail-gate.mjs");
const INSTALLER = path.join(ROOT, "scripts", "install-hook.mjs");

const DEFAULT_RULES = {
  monthly_budget_usd: 100,
  allow_subscriptions: "ask",
  max_commitment_months: 1,
  block_if_early_termination_fee: true,
  max_added_fees_percent: 10,
  require_trial_reminder: true,
};

let home: string;

function writeData(log: unknown, rules: unknown = DEFAULT_RULES) {
  mkdirSync(path.join(home, "data"), { recursive: true });
  writeFileSync(path.join(home, "data", "rules.json"), JSON.stringify(rules, null, 2));
  writeFileSync(
    path.join(home, "data", "activity_log.json"),
    typeof log === "string" ? log : JSON.stringify(log, null, 2)
  );
}

function entry(over: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    kind: "check",
    source: "mcp",
    decision: "ALLOW",
    site: "example.com",
    url: "https://shop.example.com/checkout",
    intent: "buy the thing",
    price_today: 19.99,
    recurring_price: null,
    billing_period: "one_time",
    top_reason: null,
    latency_ms: 420,
    model: "test-model",
    override_of: null,
    ...over,
  };
}

function runGate(payload: unknown, extraEnv: Record<string, string> = {}) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    encoding: "utf8",
    env: { ...process.env, GUARDRAIL_HOME: home, ...extraEnv },
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function denyReason(stdout: string): string {
  const parsed = JSON.parse(stdout);
  expect(parsed.hookSpecificOutput.hookEventName).toBe("PreToolUse");
  expect(parsed.hookSpecificOutput.permissionDecision).toBe("deny");
  expect(typeof parsed.hookSpecificOutput.permissionDecisionReason).toBe("string");
  return parsed.hookSpecificOutput.permissionDecisionReason;
}

const basePayload = (tool_name: string, tool_input: Record<string, unknown>) => ({
  session_id: "5c0f0e7a-1111-4222-8333-944455556666",
  transcript_path: "/tmp/project/.claude/projects/-tmp-project/session.jsonl",
  cwd: "/tmp/project",
  permission_mode: "default",
  hook_event_name: "PreToolUse",
  tool_name,
  tool_input,
  tool_use_id: "toolu_01ABC123",
});

const chromeClick = (text = "Buy now", url = "https://shop.example.com/checkout") =>
  basePayload("mcp__claude-in-chrome__computer", {
    action: "left_click",
    coordinate: [412, 688],
    text,
    action_summary: `Click the ${text} button on the checkout page`,
    url,
  });

const playwrightClick = (element = "Buy now") =>
  basePayload("mcp__playwright__browser_click", {
    element,
    ref: "e42",
    url: "https://shop.example.com/checkout",
  });

const bashPayment = (command = "curl -X POST https://api.stripe.com/v1/charges -d amount=1999 -d currency=usd") =>
  basePayload("Bash", { command, description: "Charge the card" });

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "guardrail-hook-"));
});

describe("guardrail-gate: purchase actions without a valid ALLOW", () => {
  it("denies a buy click with no agent check", () => {
    writeData([]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    const reason = denyReason(res.stdout);
    expect(reason).toMatch(/check_purchase/i);
  });

  it("denies a Playwright click on Buy when there is no check", () => {
    writeData([]);
    const res = runGate(playwrightClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("allows a fresh ALLOW check from an agent for the same store", () => {
    writeData([entry({ decision: "ALLOW", site: "example.com" })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("denies an expired ALLOW (older than 15 minutes)", () => {
    writeData([entry({ decision: "ALLOW", timestamp: new Date(Date.now() - 16 * 60_000).toISOString() })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/no agent check|check_purchase/i);
  });

  it("denies when the agent check was ASK", () => {
    writeData([entry({ decision: "ASK" })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/ASK/);
  });

  it("allows when an ASK check was approved by the user (override entry)", () => {
    const ask = entry({ decision: "ASK" });
    writeData([ask, entry({ kind: "override", decision: "ASK", override_of: ask.id })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("denies when the agent check was BLOCK", () => {
    writeData([entry({ decision: "BLOCK", top_reason: "Over your monthly limit." })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/BLOCK/);
  });

  it("denies while agent purchases are paused, even with a fresh ALLOW", () => {
    writeData([entry({ decision: "ALLOW" })], { ...DEFAULT_RULES, agent_purchases_paused: true });
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/paused/i);
  });

  it("denies when the fresh ALLOW is for a different store", () => {
    writeData([entry({ decision: "ALLOW", site: "other-store.com", url: "https://other-store.com/checkout" })]);
    const res = runGate(chromeClick("Buy now", "https://shop.example.com/checkout"));
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/example\.com/);
  });

  it("denies a browser_batch with a hidden buy click inside", () => {
    writeData([]);
    const res = runGate(
      basePayload("mcp__claude-in-chrome__browser_batch", {
        actions: [
          { action: "left_click", text: "Size: Large", url: "https://shop.example.com/checkout" },
          { action: "left_click", text: "Place order" },
          { action: "left_click", text: "Continue shopping" },
        ],
      })
    );
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("allows a browser_batch when a fresh ALLOW covers the store", () => {
    writeData([entry({ decision: "ALLOW", site: "example.com" })]);
    const res = runGate(
      basePayload("mcp__claude-in-chrome__browser_batch", {
        actions: [
          { action: "left_click", text: "Size: Large", url: "https://shop.example.com/checkout" },
          { action: "left_click", text: "Place order" },
        ],
      })
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("denies a key Enter on a confirm-purchase prompt", () => {
    writeData([]);
    const res = runGate(
      basePayload("mcp__Claude_Browser__key", {
        action: "key",
        key: "Enter",
        action_summary: "Press Enter to confirm purchase",
        url: "https://shop.example.com/checkout",
      })
    );
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("denies a broken activity log (fail closed)", () => {
    writeData("{ this is not json");
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/unreadable|missing/i);
  });

  it("denies when the activity log is missing", () => {
    mkdirSync(path.join(home, "data"), { recursive: true });
    writeFileSync(path.join(home, "data", "rules.json"), JSON.stringify(DEFAULT_RULES));
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/unreadable|missing/i);
  });

  it("allows a fresh ALLOW when rules.json is missing (new-user defaults, nothing paused)", () => {
    mkdirSync(path.join(home, "data"), { recursive: true });
    writeFileSync(
      path.join(home, "data", "activity_log.json"),
      JSON.stringify([entry({ decision: "ALLOW", site: "example.com" })])
    );
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("still denies when both rules.json and the activity log are missing", () => {
    mkdirSync(path.join(home, "data"), { recursive: true });
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/activity log/i);
  });

  it("denies when rules.json exists but cannot be parsed", () => {
    mkdirSync(path.join(home, "data"), { recursive: true });
    writeFileSync(path.join(home, "data", "rules.json"), "{ not json");
    writeFileSync(path.join(home, "data", "activity_log.json"), "[]");
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/rules data/i);
  });

  it("deny reason names the store when known and ends with what to do", () => {
    writeData([]);
    const reason = denyReason(runGate(chromeClick()).stdout);
    expect(reason).toContain("example.com");
    expect(reason).toMatch(/check_purchase/);
    expect(reason).toMatch(/Approve anyway/);
    expect(reason.trim()).toMatch(/in Guardrail\.$/);
  });

  it("ASK deny reason names the store when known and ends with what to do", () => {
    writeData([entry({ decision: "ASK" })]);
    const reason = denyReason(runGate(chromeClick()).stdout);
    expect(reason).toContain("ASK");
    expect(reason).toContain("example.com");
    expect(reason).toMatch(/check_purchase/);
    expect(reason.trim()).toMatch(/in Guardrail\.$/);
  });

  it("ignores a fresh ALLOW logged by a non-agent source (web/extension)", () => {
    writeData([entry({ decision: "ALLOW", source: "web" })]);
    const res = runGate(chromeClick());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("falls back to the most recent agent check when the store can't be determined", () => {
    writeData([entry({ decision: "ALLOW", site: null, url: null })]);
    const res = runGate(
      basePayload("mcp__playwright__browser_click", { element: "Buy now", ref: "e7" }) // no URL in input
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("uses the most recent agent check when the store is undetermined and that check is ASK", () => {
    writeData([
      entry({ decision: "ALLOW", timestamp: new Date(Date.now() - 60_000).toISOString() }),
      entry({ decision: "ASK", site: null, url: null, timestamp: new Date().toISOString() }),
    ]);
    const res = runGate(basePayload("mcp__playwright__browser_click", { element: "Buy now", ref: "e7" }));
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/ASK/);
  });
});

describe("guardrail-gate: Bash payment API calls", () => {
  it("denies a POST to a Stripe charge endpoint with no check", () => {
    writeData([]);
    const res = runGate(bashPayment());
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("denies a POST to a PayPal checkout endpoint", () => {
    writeData([]);
    const res = runGate(bashPayment("curl -X POST https://api.paypal.com/v2/checkout/orders -H 'Content-Type: application/json' -d '{}'"));
    expect(res.status).toBe(0);
    expect(denyReason(res.stdout)).toMatch(/check_purchase/i);
  });

  it("allows a Stripe POST when the most recent agent check is ALLOW", () => {
    writeData([entry({ decision: "ALLOW", site: null, url: null })]);
    const res = runGate(bashPayment());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("stays silent for a GET of a Stripe endpoint", () => {
    writeData([]);
    const res = runGate(bashPayment("curl https://api.stripe.com/v1/charges"));
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });
});

describe("guardrail-gate: non-purchase actions exit silently with no decision", () => {
  it("stays silent for an unrelated browser click", () => {
    writeData([]);
    const res = runGate(
      basePayload("mcp__claude-in-chrome__computer", {
        action: "left_click",
        coordinate: [200, 300],
        text: "Next page",
        action_summary: "Click the Next page button",
        url: "https://shop.example.com/catalog?page=2",
      })
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("stays silent when 'Buy' appears in a non-browser tool", () => {
    writeData([]);
    const res = runGate(
      basePayload("Write", {
        file_path: "/tmp/project/notes.md",
        content: "Buy now button copy for the landing page. Place order, checkout, subscribe.",
      })
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("stays silent for a Bash command that only echoes 'Buy now'", () => {
    writeData([]);
    const res = runGate(basePayload("Bash", { command: "echo 'Buy now'" }));
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  it("stays silent for a browser screenshot action", () => {
    writeData([]);
    const res = runGate(
      basePayload("mcp__claude-in-chrome__computer", {
        action: "screenshot",
        text: "Buy now",
        url: "https://shop.example.com/checkout",
      })
    );
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });
});

describe("install-hook", () => {
  const runInstaller = (args: string[], cwd: string, input = "", env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [INSTALLER, ...args], {
      cwd,
      input,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });

  it("--print shows the exact change and writes nothing", () => {
    const proj = mkdtempSync(path.join(os.tmpdir(), "guardrail-proj-"));
    const res = runInstaller(["--project", "--print"], proj);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("guardrail-gate.mjs");
    expect(res.stdout).toContain('"PreToolUse"');
    expect(existsSync(path.join(proj, ".claude", "settings.json"))).toBe(false);
  });

  it("does nothing when the user answers n", () => {
    const proj = mkdtempSync(path.join(os.tmpdir(), "guardrail-proj-"));
    const res = runInstaller(["--project"], proj, "n\n");
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/Cancelled/);
    expect(existsSync(path.join(proj, ".claude", "settings.json"))).toBe(false);
  });

  it("merges without touching other hooks, backs up, and uninstalls cleanly", () => {
    const proj = mkdtempSync(path.join(os.tmpdir(), "guardrail-proj-"));
    const settingsDir = path.join(proj, ".claude");
    mkdirSync(settingsDir, { recursive: true });
    const settingsPath = path.join(settingsDir, "settings.json");
    const original = {
      model: "opus",
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo existing-hook" }] }],
        PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "echo post" }] }],
      },
    };
    writeFileSync(settingsPath, JSON.stringify(original, null, 2));

    const install = runInstaller(["--project"], proj, "y\n");
    expect(install.status).toBe(0);
    expect(install.stdout).toContain("Backed up");

    const backups = readdirSync(settingsDir).filter((f) => f.startsWith("settings.json.bak-"));
    expect(backups).toHaveLength(1);
    expect(JSON.parse(readFileSync(path.join(settingsDir, backups[0]), "utf8"))).toEqual(original);

    const merged = JSON.parse(readFileSync(settingsPath, "utf8"));
    expect(merged.model).toBe("opus");
    expect(merged.hooks.PostToolUse).toEqual(original.hooks.PostToolUse);
    expect(merged.hooks.PreToolUse).toHaveLength(2);
    expect(merged.hooks.PreToolUse[0]).toEqual(original.hooks.PreToolUse[0]);
    expect(merged.hooks.PreToolUse[1].hooks[0].command).toContain("guardrail-gate.mjs");
    expect(merged.hooks.PreToolUse[1].hooks[0].command).toContain(path.join(ROOT, "hooks", "guardrail-gate.mjs"));

    // Second install is a no-op (no duplicate).
    const again = runInstaller(["--project"], proj, "y\n");
    expect(again.status).toBe(0);
    expect(again.stdout).toMatch(/already installed/i);
    expect(JSON.parse(readFileSync(settingsPath, "utf8")).hooks.PreToolUse).toHaveLength(2);

    const uninstall = runInstaller(["--project", "--uninstall"], proj, "y\n");
    expect(uninstall.status).toBe(0);
    const after = JSON.parse(readFileSync(settingsPath, "utf8"));
    expect(after).toEqual(original);
  });

  it("--user writes to $HOME/.claude/settings.json (tested with a temp HOME)", () => {
    const fakeHome = mkdtempSync(path.join(os.tmpdir(), "guardrail-home-"));
    const res = runInstaller(["--user"], fakeHome, "y\n", { HOME: fakeHome });
    expect(res.status).toBe(0);
    const written = path.join(fakeHome, ".claude", "settings.json");
    expect(existsSync(written)).toBe(true);
    const parsed = JSON.parse(readFileSync(written, "utf8"));
    expect(parsed.hooks.PreToolUse[0].hooks[0].command).toContain("guardrail-gate.mjs");
  });

  it("refuses to overwrite an unreadable settings.json", () => {
    const proj = mkdtempSync(path.join(os.tmpdir(), "guardrail-proj-"));
    mkdirSync(path.join(proj, ".claude"), { recursive: true });
    const settingsPath = path.join(proj, ".claude", "settings.json");
    writeFileSync(settingsPath, "{ broken");
    const res = runInstaller(["--project"], proj, "y\n");
    expect(res.status).toBe(1);
    expect(readFileSync(settingsPath, "utf8")).toBe("{ broken");
  });
});
