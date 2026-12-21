/**
 * Integration tests that call the real Next.js route handlers (not the helpers
 * behind them) the way a browser, the extension or a script would.
 *
 * No live model or network calls: the Fireworks key is blanked, global fetch is
 * replaced with a spy that fails the test if anything calls it, and every URL
 * used is an IP literal or a name the guard refuses before DNS.
 * Passes without a Fireworks key.
 */
import { mkdtempSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as checkPost } from "../src/app/api/check/route";
import { GET as healthGet } from "../src/app/api/health/route";
import { GET as logGet } from "../src/app/api/log/route";
import { POST as pausePost } from "../src/app/api/rules/pause/route";
import { GET as rulesGet, PUT as rulesPut } from "../src/app/api/rules/route";
import { POST as storesPost } from "../src/app/api/rules/stores/route";

const APP = { origin: "http://localhost:3000" };
const EVIL = { origin: "https://evil.example" };
const EXT = { origin: "chrome-extension://abcdef" };

const VALID_RULES = {
  monthly_budget_usd: 100,
  allow_subscriptions: "ask",
  max_commitment_months: 1,
  block_if_early_termination_fee: true,
  max_added_fees_percent: 10,
  require_trial_reminder: true,
};

let fetchSpy: ReturnType<typeof vi.fn>;
const savedKey = process.env.FIREWORKS_API_KEY;

beforeEach(() => {
  process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-api-int-"));
  process.env.FIREWORKS_API_KEY = "";
  fetchSpy = vi.fn(async () => {
    throw new Error("network call attempted in an offline test");
  });
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (savedKey === undefined) delete process.env.FIREWORKS_API_KEY;
  else process.env.FIREWORKS_API_KEY = savedKey;
});

function req(
  route: string,
  opts: { method?: string; headers?: Record<string, string>; body?: unknown; raw?: string; host?: string } = {}
) {
  const method = opts.method ?? "POST";
  const hasBody = opts.body !== undefined || opts.raw !== undefined;
  return new Request(`http://localhost:3000${route}`, {
    method,
    headers: {
      host: opts.host ?? "localhost:3000",
      ...(hasBody ? { "content-type": "application/json" } : {}),
      ...opts.headers,
    },
    ...(hasBody ? { body: opts.raw ?? JSON.stringify(opts.body) } : {}),
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("POST /api/check: bad input is a 400, never a model call", () => {
  const cases: [string, { body?: unknown; raw?: string }][] = [
    ["invalid JSON", { raw: "{not json" }],
    ["empty object (no url, no page text)", { body: {} }],
    ["url that is not a URL", { body: { url: "not a url" } }],
    ["url longer than 2048 characters", { body: { url: `https://example.com/${"a".repeat(2100)}` } }],
    ["whitespace-only page text", { body: { pageText: "   " } }],
    ["negative max price", { body: { pageText: "Plan $10/mo", max_price_usd: -5 } }],
    ["unknown source", { body: { pageText: "Plan $10/mo", source: "hacker" } }],
    ["rules smuggled into a check", { body: { pageText: "Plan $10/mo", rules: { monthly_budget_usd: 1e9 } } }],
  ];
  for (const [name, c] of cases) {
    it(`refuses ${name}`, async () => {
      const res = await checkPost(req("/api/check", { ...c, headers: APP }));
      expect(res.status).toBe(400);
      const body = await json(res);
      expect(body.code).toBe("bad_input");
      expect(typeof body.error).toBe("string");
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  }

  it("refuses a body sent as text/plain (no CORS-simple form posts)", async () => {
    const res = await checkPost(
      new Request("http://localhost:3000/api/check", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "text/plain", ...APP },
        body: JSON.stringify({ pageText: "Plan $10/mo" }),
      })
    );
    expect(res.status).toBe(400);
  });
});

describe("POST /api/check: private and local addresses are refused before any fetch", () => {
  const urls = [
    "http://localhost/admin",
    "http://127.0.0.1/",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://172.16.0.1/",
    "http://169.254.169.254/latest/meta-data/", // cloud metadata
    "http://[::1]/",
    "http://0.0.0.0/",
    "http://intranet/", // single-label name
    "file:///etc/passwd",
    "ftp://example.com/",
    "http://user:pass@example.com/",
    "http://example.com:8080/",
  ];
  for (const url of urls) {
    it(`refuses ${url}`, async () => {
      const res = await checkPost(req("/api/check", { body: { url }, headers: APP }));
      expect(res.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  }
});

describe("cross-site requests are refused with 403", () => {
  it("POST /api/check from another website", async () => {
    const res = await checkPost(req("/api/check", { body: { pageText: "Plan $10/mo" }, headers: EVIL }));
    expect(res.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("POST /api/check from a sandboxed page (Origin: null)", async () => {
    const res = await checkPost(req("/api/check", { body: { pageText: "Plan $10/mo" }, headers: { origin: "null" } }));
    expect(res.status).toBe(403);
  });
  it("PUT /api/rules from another website, and the rules are unchanged", async () => {
    const before = await json(await rulesGet(req("/api/rules", { method: "GET" })));
    const res = await rulesPut(
      req("/api/rules", { method: "PUT", body: { ...VALID_RULES, monthly_budget_usd: 999999 }, headers: EVIL })
    );
    expect(res.status).toBe(403);
    const after = await json(await rulesGet(req("/api/rules", { method: "GET" })));
    expect(after.rules).toEqual(before.rules);
  });
  it("PUT /api/rules from the extension (not allowed on this route)", async () => {
    const res = await rulesPut(req("/api/rules", { method: "PUT", body: VALID_RULES, headers: EXT }));
    expect(res.status).toBe(403);
  });
  it("POST /api/rules/pause from another website", async () => {
    const res = await pausePost(req("/api/rules/pause", { body: { paused: false }, headers: EVIL }));
    expect(res.status).toBe(403);
  });
  it("POST /api/rules/stores from another website", async () => {
    const res = await storesPost(req("/api/rules/stores", { body: { list: "trusted", action: "add", store: "evil.example" }, headers: EVIL }));
    expect(res.status).toBe(403);
  });
  it("GET /api/rules and /api/log with a rebound Host (DNS rebinding)", async () => {
    expect((await rulesGet(req("/api/rules", { method: "GET", host: "evil.example:3000" }))).status).toBe(403);
    expect((await logGet(req("/api/log", { method: "GET", host: "evil.example:3000" }))).status).toBe(403);
  });
  it("GET /api/rules from a LAN address", async () => {
    expect((await rulesGet(req("/api/rules", { method: "GET", host: "192.168.1.5:3000" }))).status).toBe(403);
  });
});

describe("PUT /api/rules validation", () => {
  const bad: [string, Record<string, unknown>][] = [
    ["a negative budget", { ...VALID_RULES, monthly_budget_usd: -1 }],
    ["a zero budget", { ...VALID_RULES, monthly_budget_usd: 0 }],
    ["a budget given as a string", { ...VALID_RULES, monthly_budget_usd: "100" }],
    ["an unknown subscription mode", { ...VALID_RULES, allow_subscriptions: "maybe" }],
    ["fractional commitment months", { ...VALID_RULES, max_commitment_months: 1.5 }],
    ["fees percent over 100", { ...VALID_RULES, max_added_fees_percent: 101 }],
    ["a missing required rule", (({ require_trial_reminder: _drop, ...rest }) => rest)(VALID_RULES)],
    ["an unknown field (strict schema)", { ...VALID_RULES, is_admin: true }],
    ["a monthly total over the cap", { ...VALID_RULES, monthly_total_usd: 2_000_000 }],
  ];
  for (const [name, body] of bad) {
    it(`refuses ${name} with 400 and saves nothing`, async () => {
      const before = await json(await rulesGet(req("/api/rules", { method: "GET" })));
      const res = await rulesPut(req("/api/rules", { method: "PUT", body, headers: APP }));
      expect(res.status).toBe(400);
      const after = await json(await rulesGet(req("/api/rules", { method: "GET" })));
      expect(after.rules).toEqual(before.rules);
    });
  }

  it("accepts a valid rule set from the app and returns it", async () => {
    const res = await rulesPut(
      req("/api/rules", { method: "PUT", body: { ...VALID_RULES, allow_subscriptions: "block" }, headers: APP })
    );
    expect(res.status).toBe(200);
    const body = await json(res);
    expect((body.rules as Record<string, unknown>).allow_subscriptions).toBe("block");
  });

  it("lets a script tighten the rules without the owner token, but not loosen them", async () => {
    // Tighten: budget 100 -> 50.
    const tighter = await rulesPut(req("/api/rules", { method: "PUT", body: { ...VALID_RULES, monthly_budget_usd: 50 } }));
    expect(tighter.status).toBe(200);
    // Loosen back: budget 50 -> 500, no owner token.
    const looser = await rulesPut(req("/api/rules", { method: "PUT", body: { ...VALID_RULES, monthly_budget_usd: 500 } }));
    expect(looser.status).toBe(403);
  });
});

describe("GET /api/health never returns the key", () => {
  it("reports keyConfigured without the key value", async () => {
    const secret = "fw_TESTONLY_do_not_leak_0123456789abcdef";
    process.env.FIREWORKS_API_KEY = secret;
    const res = await healthGet();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(secret);
    expect(text).not.toContain("TESTONLY");
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.keyConfigured).toBe(true);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("reports keyConfigured: false when there is no key", async () => {
    process.env.FIREWORKS_API_KEY = "";
    const body = await json(await healthGet());
    expect(body.keyConfigured).toBe(false);
  });
});
