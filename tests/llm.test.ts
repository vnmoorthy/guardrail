import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normaliseModelOutput } from "../src/lib/normalise-output";
import { ExtractionSchema } from "../src/lib/types";
import { extractTerms, resolveFallbackModel, resolveModel } from "../src/lib/llm";
import { extraction, ev } from "./fixtures";

const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

const good = JSON.stringify(extraction({ price_today: ev(29.99, "$29.99") }));

beforeEach(() => {
  process.env.FIREWORKS_API_KEY = "test-key";
  delete process.env.FIREWORKS_MODEL;
  delete process.env.FIREWORKS_FALLBACK_MODEL;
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

  it("gives up with llm_failed after the retry and the fallback", async () => {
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

describe("fallback model (F33)", () => {
  const PRIMARY = "accounts/fireworks/routers/glm-5p3-flash-ultrafast";
  const FALLBACK = "accounts/fireworks/models/glm-5p3-flash";
  const status = (n: number) => () => Promise.resolve(new Response("", { status: n }));
  /** Stub fetch per model; returns the list of models called, in order. */
  const stub = (primary: () => Promise<Response>, fallback: () => Promise<Response>) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
      const { model } = JSON.parse(init.body);
      calls.push(model);
      return model === PRIMARY ? primary() : fallback();
    });
    return calls;
  };
  const ok = () => Promise.resolve(reply(good));

  it("goes straight to the fallback when the primary is gone (403/404)", async () => {
    for (const code of [403, 404]) {
      const calls = stub(status(code), ok);
      expect((await extractTerms("x")).model).toBe(FALLBACK);
      expect(calls).toEqual([PRIMARY, FALLBACK]);
    }
  });
  it("uses the fallback after the retry on 429, 5xx and timeouts", async () => {
    const timeout = () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" }));
    for (const primary of [status(429), status(503), timeout]) {
      const calls = stub(primary, ok);
      expect((await extractTerms("x")).model).toBe(FALLBACK);
      expect(calls).toEqual([PRIMARY, PRIMARY, FALLBACK]);
    }
  });
  it("reports the primary and never calls the fallback when the primary answers", async () => {
    const calls = stub(ok, ok);
    expect((await extractTerms("x")).model).toBe(PRIMARY);
    expect(calls).toEqual([PRIMARY]);
  });
  it("fails clearly when both fail, and blames the key only when both answer 403", async () => {
    stub(status(503), status(503));
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "llm_failed" });
    stub(status(404), status(404));
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "llm_failed" });
    stub(status(403), status(403));
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "key_missing" });
  });
  it("can be changed or turned off", async () => {
    expect(resolveFallbackModel()).toBe(FALLBACK);
    expect(resolveFallbackModel("accounts/me/models/y")).toBe("accounts/me/models/y");
    expect(resolveFallbackModel("")).toBeNull();
    process.env.FIREWORKS_FALLBACK_MODEL = "";
    const calls = stub(status(503), ok);
    await expect(extractTerms("x")).rejects.toMatchObject({ code: "llm_failed" });
    expect(calls).toEqual([PRIMARY, PRIMARY]);
  });
});

describe("normaliseModelOutput (F34)", () => {
  const parse = (over: object) => ExtractionSchema.parse(normaliseModelOutput({ ...extraction(), ...over }));
  it("drops catches without a quote or name and keeps the rest", () => {
    const keep = { name: "Must call to claim offer", quote: "Must call" };
    const ex = parse({ other_catches: [{ name: "a", quote: null }, { name: " ", quote: "b" }, { quote: "c" }, null, keep] });
    expect(ex.other_catches).toEqual([keep]);
  });
  it("keeps fees and add-ons that lack a quote, since they can change the verdict", () => {
    const ex = parse({ added_fees: [{ name: "Service fee", amount: 10, quote: null }], pre_ticked_addons: [{ name: "Insurance" }] });
    expect(ex.added_fees).toEqual([{ name: "Service fee", amount: 10, percent: null, quote: "" }]);
    expect(ex.pre_ticked_addons).toEqual([{ name: "Insurance", price_impact: null, quote: "" }]);
  });
  it("reads null lists, null fields and blank strings as not found", () => {
    const ex = parse({ added_fees: null, trial_days: null, trial_converts_on_or_after: { value: "", quote: "" } });
    expect(ex.added_fees).toEqual([]);
    expect(ex.trial_days).toEqual({ value: null, quote: null });
    expect(ex.trial_converts_on_or_after).toEqual({ value: null, quote: null });
  });
  it("still rejects answers that are really malformed", () => {
    expect(ExtractionSchema.safeParse(normaliseModelOutput({ price_today: "lots" })).success).toBe(false);
    expect(ExtractionSchema.safeParse(normaliseModelOutput([])).success).toBe(false);
  });
});
