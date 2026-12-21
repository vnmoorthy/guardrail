import { mkdtempSync } from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { ownerToken } from "../src/lib/api";
import { appendLog, markPurchased, readLog } from "../src/lib/store";
import { POST as declinePost } from "../src/app/api/log/decline/route";

beforeEach(() => {
  process.env.GUARDRAIL_HOME = mkdtempSync(path.join(os.tmpdir(), "guardrail-decline-api-"));
});

const APP = { origin: "http://localhost:3000" };
const EXT = { origin: "chrome-extension://abcdef" };

function post(body: unknown, headers: Record<string, string>) {
  return new Request("http://localhost:3000/api/log/decline", {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function aCheck() {
  return appendLog({
    kind: "check",
    source: "web",
    decision: "ASK",
    site: "example.com",
    url: "https://example.com/p",
    intent: null,
    price_today: 20,
    recurring_price: null,
    billing_period: "one_time",
    currency: "USD",
    top_reason: null,
    latency_ms: 1,
    model: "m",
    override_of: null,
  });
}

describe("POST /api/log/decline", () => {
  it("lets the app record Don't buy, and undo it", async () => {
    const c = await aCheck();
    let res = await declinePost(post({ id: c.id, declined: true }, APP));
    expect(res.status).toBe(200);
    expect((await readLog())[0].declined_at).toEqual(expect.any(String));
    res = await declinePost(post({ id: c.id, declined: false }, APP));
    expect(res.status).toBe(200);
    expect((await readLog())[0].declined_at).toBeNull();
  });
  it("clears an earlier I bought this", async () => {
    const c = await aCheck();
    await markPurchased(c.id, true);
    await declinePost(post({ id: c.id, declined: true }, APP));
    const e = (await readLog())[0];
    expect(e.purchased_at).toBeNull();
    expect(e.declined_at).toEqual(expect.any(String));
  });
  it("refuses the extension and scripts without the owner token", async () => {
    const c = await aCheck();
    expect((await declinePost(post({ id: c.id, declined: true }, EXT))).status).toBe(403);
    expect((await declinePost(post({ id: c.id, declined: true }, {}))).status).toBe(403);
    expect((await readLog())[0].declined_at ?? null).toBeNull();
    const ok = await declinePost(post({ id: c.id, declined: true }, { "x-guardrail-token": await ownerToken() }));
    expect(ok.status).toBe(200);
  });
  it("validates the body", async () => {
    expect((await declinePost(post({ id: "x" }, APP))).status).toBe(400);
    expect((await declinePost(post({ id: "missing", declined: true }, APP))).status).toBe(400);
    expect((await declinePost(post({ id: "x", declined: true, extra: 1 }, APP))).status).toBe(400);
  });
});
