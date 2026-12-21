import { mkdtempSync } from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { ownerToken } from "../src/lib/api";
import { appendLog, loadRules, mutateRules, readLog } from "../src/lib/store";
import { POST as checkPost } from "../src/app/api/check/route";
import { GET as logGet } from "../src/app/api/log/route";
import { POST as purchasePost } from "../src/app/api/log/purchase/route";
import { POST as pausePost } from "../src/app/api/rules/pause/route";
import { PUT as rulesPut } from "../src/app/api/rules/route";
import { POST as storesPost } from "../src/app/api/rules/stores/route";

beforeEach(() => {
  process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-controls-api-"));
});

const APP = { origin: "http://localhost:3000" };
const EXT = { origin: "chrome-extension://abcdef" };
const SCRIPT = {};

function post(route: string, body: unknown, headers: Record<string, string>, method = "POST") {
  return new Request(`http://localhost:3000${route}`, {
    method,
    headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function aCheck(price = 20) {
  return appendLog({
    kind: "check",
    source: "web",
    decision: "ASK",
    site: "example.com",
    url: "https://example.com/p",
    intent: null,
    price_today: price,
    recurring_price: null,
    billing_period: "one_time",
    currency: "USD",
    top_reason: null,
    latency_ms: 1,
    model: "m",
    override_of: null,
  });
}

describe("POST /api/log/purchase", () => {
  it("lets the app mark a purchase, and undo it", async () => {
    const c = await aCheck(20);
    let res = await purchasePost(post("/api/log/purchase", { id: c.id, bought: true }, APP));
    expect(res.status).toBe(200);
    res = await purchasePost(post("/api/log/purchase", { id: c.id, bought: false }, APP));
    expect(res.status).toBe(200);
    expect((await readLog())[0].purchased_at).toBeNull();
  });
  it("gives a chrome-extension Origin no exemption: owner token required (sec2 #1)", async () => {
    const c = await aCheck(20);
    expect((await purchasePost(post("/api/log/purchase", { id: c.id, bought: true }, EXT))).status).toBe(403);
    expect((await readLog())[0].purchased_at ?? null).toBeNull();
    const ok = await purchasePost(
      post("/api/log/purchase", { id: c.id, bought: true }, { ...EXT, "x-guardrail-token": await ownerToken() })
    );
    expect(ok.status).toBe(200);
  });
  it("refuses an agent with a shell unless it has the owner token", async () => {
    const c = await aCheck();
    expect((await purchasePost(post("/api/log/purchase", { id: c.id, bought: true }, SCRIPT))).status).toBe(403);
    const ok = await purchasePost(
      post("/api/log/purchase", { id: c.id, bought: true }, { "x-guardrail-token": await ownerToken() })
    );
    expect(ok.status).toBe(200);
  });
  it("validates the body", async () => {
    expect((await purchasePost(post("/api/log/purchase", { id: "x" }, APP))).status).toBe(400);
    expect((await purchasePost(post("/api/log/purchase", { id: "missing", bought: true }, APP))).status).toBe(400);
  });
  it("GET /api/log reports confirmed this month", async () => {
    const c = await aCheck(82);
    await purchasePost(post("/api/log/purchase", { id: c.id, bought: true }, APP));
    const json = await (await logGet(new Request("http://localhost:3000/api/log", { headers: { host: "localhost:3000" } }))).json();
    expect(json.month).toMatchObject({ usd: 82, count: 1 });
  });
});

describe("POST /api/rules/stores", () => {
  it("adds and removes stores, normalised to the registrable domain", async () => {
    const res = await storesPost(post("/api/rules/stores", { list: "blocked", action: "add", store: "https://shop.ADT.com/x" }, APP));
    expect(res.status).toBe(200);
    expect((await loadRules()).blocked_stores).toEqual(["adt.com"]);
    await storesPost(post("/api/rules/stores", { list: "blocked", action: "remove", store: "adt.com" }, APP));
    expect((await loadRules()).blocked_stores).toEqual([]);
  });
  it("lets scripts tighten (block, untrust) but not loosen without the token", async () => {
    expect((await storesPost(post("/api/rules/stores", { list: "blocked", action: "add", store: "adt.com" }, SCRIPT))).status).toBe(200);
    expect((await storesPost(post("/api/rules/stores", { list: "blocked", action: "remove", store: "adt.com" }, SCRIPT))).status).toBe(403);
    expect((await storesPost(post("/api/rules/stores", { list: "trusted", action: "add", store: "x.com" }, SCRIPT))).status).toBe(403);
    expect((await storesPost(post("/api/rules/stores", { list: "blocked", action: "add", store: "x.com" }, EXT))).status).toBe(403);
  });
  it("rejects bad domains and a 101st store", async () => {
    expect((await storesPost(post("/api/rules/stores", { list: "blocked", action: "add", store: "nope" }, APP))).status).toBe(400);
    await mutateRules((r) => ({ ...r, blocked_stores: Array.from({ length: 100 }, (_, i) => `s${i}.com`) }));
    const res = await storesPost(post("/api/rules/stores", { list: "blocked", action: "add", store: "x.com" }, APP));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/up to 100/);
  });
});

describe("POST /api/rules/pause", () => {
  it("anyone local can pause; only the owner can resume", async () => {
    expect((await pausePost(post("/api/rules/pause", { paused: true }, SCRIPT))).status).toBe(200);
    expect((await loadRules()).agent_purchases_paused).toBe(true);
    expect((await pausePost(post("/api/rules/pause", { paused: false }, SCRIPT))).status).toBe(403);
    expect((await pausePost(post("/api/rules/pause", { paused: false }, APP))).status).toBe(200);
    expect((await loadRules()).agent_purchases_paused).toBe(false);
  });
});

describe("PUT /api/rules with spending controls", () => {
  const six = {
    monthly_budget_usd: 100,
    allow_subscriptions: "ask",
    max_commitment_months: 1,
    block_if_early_termination_fee: true,
    max_added_fees_percent: 10,
    require_trial_reminder: true,
  };
  it("keeps store lists and the pause when a client sends only the original rules", async () => {
    await mutateRules((r) => ({ ...r, blocked_stores: ["adt.com"], agent_purchases_paused: true }));
    expect((await rulesPut(post("/api/rules", six, APP, "PUT"))).status).toBe(200);
    const r = await loadRules();
    expect(r.blocked_stores).toEqual(["adt.com"]);
    expect(r.agent_purchases_paused).toBe(true);
  });
  it("validates monthly_total_usd and refuses loosening it from scripts", async () => {
    expect((await rulesPut(post("/api/rules", { ...six, monthly_total_usd: -5 }, APP, "PUT"))).status).toBe(400);
    expect((await rulesPut(post("/api/rules", { ...six, monthly_total_usd: 100 }, SCRIPT, "PUT"))).status).toBe(200);
    expect((await rulesPut(post("/api/rules", { ...six, monthly_total_usd: null }, SCRIPT, "PUT"))).status).toBe(403);
    expect((await rulesPut(post("/api/rules", { ...six, monthly_total_usd: null }, APP, "PUT"))).status).toBe(200);
    expect((await loadRules()).monthly_total_usd).toBeNull();
  });
});

describe("POST /api/check while agent buying is paused (sec2 #10)", () => {
  it("treats a non-browser client as an agent unless it sends the owner token", async () => {
    await mutateRules((r) => ({ ...r, agent_purchases_paused: true }));
    const res = await checkPost(post("/api/check", { url: "https://example.com/p", source: "web" }, SCRIPT));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.decision).toBe("BLOCK");
    expect(json.reasons[0].rule).toBe("agent_purchases_paused");
  });
  it("lets the owner token through to the normal check", async () => {
    await mutateRules((r) => ({ ...r, agent_purchases_paused: true, blocked_stores: ["example.com"] }));
    const res = await checkPost(
      post("/api/check", { url: "https://example.com/p" }, { "x-guardrail-token": await ownerToken() })
    );
    const json = await res.json();
    expect(json.reasons[0].rule).toBe("blocked_stores");
  });
  it("does not pause the web app", async () => {
    await mutateRules((r) => ({ ...r, agent_purchases_paused: true, blocked_stores: ["example.com"] }));
    const json = await (await checkPost(post("/api/check", { url: "https://example.com/p" }, APP))).json();
    expect(json.reasons[0].rule).toBe("blocked_stores");
  });
});

describe("POST /api/check with a blocked store", () => {
  it("blocks before any fetch or model call", async () => {
    await mutateRules((r) => ({ ...r, blocked_stores: ["adt.com"] }));
    const res = await checkPost(post("/api/check", { url: "https://www.adt.com/pricing" }, APP));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.decision).toBe("BLOCK");
    expect(json.reasons[0].rule).toBe("blocked_stores");
  });
});
