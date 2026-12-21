import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ev, extraction } from "./fixtures";
import {
  COMPARE_MODEL,
  FABLE_5_2,
  OPUS_5_5,
  comparisonFor,
  costOfCalls,
  formatUsd,
  priceFor,
  timesCheaper,
  usdFor,
  zeroCost,
} from "../src/lib/pricing";
import { extractTerms, usageOf } from "../src/lib/llm";
import { runCheck } from "../src/lib/check";
import { LogEntrySchema, mutateRules, readLog } from "../src/lib/store";

const UF = "accounts/fireworks/routers/glm-5p3-flash-ultrafast";
const STD = "accounts/fireworks/models/glm-5p3-flash";
const call = (model: string, input: number, cached: number, output: number) => ({
  model,
  input_tokens: input,
  cached_tokens: cached,
  output_tokens: output,
});

describe("pricing maths", () => {
  it("prices Fireworks tokens, cached tokens at the cached rate", () => {
    // 1M uncached input + 1M output = 0.15 + 0.50
    expect(costOfCalls([call(UF, 1_000_000, 0, 1_000_000)])!.usd).toBeCloseTo(0.65, 10);
    // 1M input of which 1M cached = 0.03
    expect(costOfCalls([call(UF, 1_000_000, 1_000_000, 0)])!.usd).toBeCloseTo(0.03, 10);
    // 2,000 input (1,000 cached), 500 output
    const c = costOfCalls([call(UF, 2000, 1000, 500)])!;
    expect(c.usd).toBeCloseTo((1000 * 0.15 + 1000 * 0.03 + 500 * 0.5) / 1e6, 12);
  });

  it("prices the same tokens on Opus 5.5 when asked for Opus", () => {
    expect(comparisonFor(call(UF, 2000, 1500, 500), OPUS_5_5)).toEqual({
      label: "Claude Opus 5.5",
      usd: (2000 * 4 + 500 * 20) / 1e6,
    });
    expect(timesCheaper([call(UF, 2000, 0, 500)], OPUS_5_5)).toBeCloseTo((2000 * 4 + 500 * 20) / (2000 * 0.15 + 500 * 0.5), 10);
  });

  it("compares with Claude Fable 5.2 by default, every input token at the normal input rate", () => {
    expect(COMPARE_MODEL).toBe(FABLE_5_2);
    expect(FABLE_5_2).toMatchObject({ label: "Claude Fable 5.2", input: 8, output: 40 });
    const c = costOfCalls([call(UF, 2000, 2000, 500)])!;
    expect(c.compare.label).toBe("Claude Fable 5.2");
    expect(c.compare.usd).toBeCloseTo((2000 * 8 + 500 * 40) / 1e6, 12);
    // Fable list prices are exactly twice Opus 5.5's, so the figure is twice the Opus one.
    expect(comparisonFor(c).usd).toBeCloseTo(2 * comparisonFor(c, OPUS_5_5).usd, 12);
  });

  it("matches the card example: about $0.0005 on Fireworks, about $0.032 on Fable 5.2", () => {
    const c = costOfCalls([call(UF, 2600, 0, 280)])!;
    expect(formatUsd(c.usd)).toBe("$0.00053");
    expect(formatUsd(comparisonFor(c).usd)).toBe("$0.032");
  });

  it("an old entry stored with an Opus comparison is shown as Fable from its token counts", () => {
    const old = { input_tokens: 2000, cached_tokens: 0, output_tokens: 500, usd: 0.00055, compare: { label: "Claude Opus 5.5", usd: 0.018 } };
    expect(LogEntrySchema.shape.cost.parse(old)).toEqual(old);
    const shown = comparisonFor(old);
    expect(shown.label).toBe("Claude Fable 5.2");
    expect(shown.usd).toBeCloseTo(0.036, 12);
    expect(old.compare).toEqual({ label: "Claude Opus 5.5", usd: 0.018 });
  });

  it("states the multiple with no caching on either side", () => {
    const fully = [call(UF, 2000, 2000, 500)];
    const none = [call(UF, 2000, 0, 500)];
    expect(timesCheaper(fully)).toBeCloseTo(timesCheaper(none)!, 10);
    expect(timesCheaper(none)).toBeCloseTo((2000 * 8 + 500 * 40) / (2000 * 0.15 + 500 * 0.5), 10);
  });

  it("gives no cost and no comparison for an unknown model", () => {
    expect(priceFor("accounts/someone/models/mystery")).toBeNull();
    expect(costOfCalls([call("accounts/someone/models/mystery", 10, 0, 10)])).toBeNull();
    expect(costOfCalls([call(UF, 10, 0, 10), call("unknown", 0, 0, 0)])).toBeNull();
    expect(timesCheaper([call("unknown", 10, 0, 10)])).toBeNull();
  });

  it("sums several calls, each at its own model's price", () => {
    const c = costOfCalls([call(UF, 1000, 0, 100), call(UF, 1000, 0, 100), call(STD, 1000, 0, 100)])!;
    expect(c.input_tokens).toBe(3000);
    expect(c.output_tokens).toBe(300);
    expect(c.usd).toBeCloseTo((3000 * 0.15 + 300 * 0.5) / 1e6, 12);
  });

  it("clamps cached tokens to the input count", () => {
    expect(usdFor(call(UF, 100, 500, 0), OPUS_5_5, { useCachedRate: true })).toBeCloseTo((100 * 4) / 1e6, 12);
  });

  it("formats receipt amounts", () => {
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.0006)).toBe("$0.0006");
    expect(formatUsd(0.01912)).toBe("$0.019");
    expect(formatUsd(16.418)).toBe("$16.42");
    expect(formatUsd(16416.3)).toBe("$16,416");
  });

  it("zero cost has zero tokens", () => {
    expect(zeroCost()).toEqual({
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      usd: 0,
      compare: { label: "Claude Fable 5.2", usd: 0 },
    });
  });
});

describe("usage from Fireworks", () => {
  const good = JSON.stringify(extraction({ price_today: ev(29.99, "$29.99") }));
  const reply = (content: string, usage?: object, status = 200) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }], ...(usage ? { usage } : {}) }), { status });
  const u = (p: number, c: number, cached = 0) => ({
    prompt_tokens: p,
    completion_tokens: c,
    prompt_tokens_details: { cached_tokens: cached },
  });

  beforeEach(() => {
    process.env.FIREWORKS_API_KEY = "test-key";
    delete process.env.FIREWORKS_MODEL;
    delete process.env.FIREWORKS_FALLBACK_MODEL;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.FIREWORKS_API_KEY;
  });

  it("reads prompt, completion and cached tokens", () => {
    expect(usageOf({ usage: u(10, 5, 4) }, UF)).toEqual(call(UF, 10, 4, 5));
    expect(usageOf({}, UF)).toBeNull();
  });

  it("sums a failed attempt and its retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(reply("not json", u(1000, 200))).mockResolvedValueOnce(reply(good, u(1000, 300, 900)))
    );
    const r = await extractTerms("eBook $29.99");
    expect(r.calls).toEqual([call(UF, 1000, 0, 200), call(UF, 1000, 900, 300)]);
    const c = costOfCalls(r.calls!)!;
    expect(c.output_tokens).toBe(500);
    expect(c.usd).toBeCloseTo((1100 * 0.15 + 900 * 0.03 + 500 * 0.5) / 1e6, 12);
  });

  it("sums the primary's two attempts and the fallback, each at its own model", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply("bad", u(100, 10)))
        .mockResolvedValueOnce(reply("bad", u(100, 10)))
        .mockResolvedValueOnce(reply(good, u(100, 10)))
    );
    const r = await extractTerms("eBook $29.99");
    expect(r.model).toBe(STD);
    expect(r.calls!.map((c) => c.model)).toEqual([UF, UF, STD]);
    expect(costOfCalls(r.calls!)!.input_tokens).toBe(300);
  });

  it("an answered call without usage makes the cost unknown, not $0", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(good)));
    const r = await extractTerms("eBook $29.99");
    expect(costOfCalls(r.calls!)).toBeNull();
  });

  it("a refused call (404) is not billed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(reply(good, u(50, 5)))
    );
    const r = await extractTerms("eBook $29.99");
    expect(r.calls).toEqual([call(STD, 50, 0, 5)]);
  });
});

describe("cost on checks and the log", () => {
  let home: string;
  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), "guardrail-cost-"));
    process.env.GUARDRAIL_HOME = home;
    process.env.FIREWORKS_API_KEY = "test-key";
    delete process.env.FIREWORKS_MODEL;
    delete process.env.FIREWORKS_FALLBACK_MODEL;
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete process.env.GUARDRAIL_HOME;
    delete process.env.FIREWORKS_API_KEY;
    await fs.rm(home, { recursive: true, force: true });
  });

  it("puts the cost on the result and in the log", async () => {
    const body = JSON.stringify(extraction({ price_today: ev(5, "$5"), billing_period: ev("one_time" as const, "One-time payment") }));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: body } }], usage: { prompt_tokens: 2000, completion_tokens: 400 } }),
          { status: 200 }
        )
      )
    );
    const r = await runCheck({ pageText: "Ebook $5. One-time payment", intent: "buy" }, { source: "web" });
    expect(r.cost).toMatchObject({ input_tokens: 2000, cached_tokens: 0, output_tokens: 400 });
    expect(r.cost!.usd).toBeCloseTo((2000 * 0.15 + 400 * 0.5) / 1e6, 12);
    expect(r.cost!.compare.usd).toBeCloseTo((2000 * 8 + 400 * 40) / 1e6, 12);
    const [entry] = await readLog();
    expect(entry.cost).toEqual(r.cost);
  });

  it("a blocked store makes no model call: zero tokens, $0", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await mutateRules((rules) => ({ ...rules, blocked_stores: ["adt.com"] }));
    const r = await runCheck({ url: "https://www.adt.com/pricing" }, { source: "web" });
    expect(r.decision).toBe("BLOCK");
    expect(fetch).not.toHaveBeenCalled();
    expect(r.cost).toEqual(zeroCost());
    expect((await readLog())[0].cost).toEqual(zeroCost());
  });

  it("old log entries without a cost stay valid", async () => {
    const old = {
      id: "a",
      timestamp: "2026-11-01T00:00:00.000Z",
      kind: "check",
      source: "web",
      decision: "ALLOW",
      site: "example.com",
      url: null,
      intent: null,
      price_today: 5,
      recurring_price: null,
      billing_period: "one_time",
      top_reason: null,
      latency_ms: 700,
      model: UF,
      override_of: null,
    };
    expect(LogEntrySchema.safeParse(old).success).toBe(true);
    await fs.mkdir(path.join(home, "data"), { recursive: true });
    await fs.writeFile(path.join(home, "data", "activity_log.json"), JSON.stringify([old]));
    const log = await readLog();
    expect(log).toHaveLength(1);
    expect(log[0].cost).toBeUndefined();
  });
});
