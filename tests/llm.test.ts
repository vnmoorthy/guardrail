import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractTerms, resolveModel } from "../src/lib/llm";
import { extraction, ev } from "./fixtures";

const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

const good = JSON.stringify(extraction({ price_today: ev(29.99, "$29.99") }));

beforeEach(() => {
  process.env.FIREWORKS_API_KEY = "test-key";
  delete process.env.FIREWORKS_MODEL;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.FIREWORKS_API_KEY;
});

describe("resolveModel", () => {
  it("expands short ids to the Fireworks router path and keeps full ids", () => {
    expect(resolveModel()).toBe("accounts/fireworks/routers/glm-5p3-flash-ultrafast");
    expect(resolveModel("accounts/fireworks/models/x")).toBe("accounts/fireworks/models/x");
  });
});

describe("extractTerms", () => {
  it("returns a validated extraction with model and latency", async () => {
    const fetch = vi.fn().mockResolvedValue(reply("```json\n" + good + "\n```"));
    vi.stubGlobal("fetch", fetch);
    const r = await extractTerms("eBook $29.99", "buy it");
    expect(r.extraction.price_today.value).toBe(29.99);
    expect(r.model).toContain("glm-5p3-flash-ultrafast");
    expect(r.latency_ms).toBeGreaterThanOrEqual(0);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.temperature).toBe(0);
    expect(body.reasoning_effort).toBe("low");
    expect(body.messages[1].content).toContain("The user's intent: buy it");
  });

  it("retries once after invalid output, then succeeds", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply('{"price_today": "lots"}')).mockResolvedValueOnce(reply(good));
    vi.stubGlobal("fetch", fetch);
    await expect(extractTerms("x")).resolves.toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up after one retry with an llm_failed error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply("not json")));
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "llm_failed", status: 502 });
  });

  it("retries on 5xx but not on a rejected key", async () => {
    const f1 = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(reply(good));
    vi.stubGlobal("fetch", f1);
    await extractTerms("x");
    expect(f1).toHaveBeenCalledTimes(2);

    const f2 = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    vi.stubGlobal("fetch", f2);
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "key_missing", status: 503 });
    expect(f2).toHaveBeenCalledTimes(1);
  });

  it("fails fast with key_missing when no key is configured", async () => {
    process.env.FIREWORKS_API_KEY = "  ";
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "key_missing" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
