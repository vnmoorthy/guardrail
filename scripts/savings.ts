/**
 * npm run savings — what one check costs on Fireworks, and what the same
 * tokens would cost on Claude Fable 5.2 (headline) and Claude Opus 5.5. Runs the three saved examples
 * SAVINGS_N times each (default 5) through the real check pipeline against the
 * live Fireworks model, in a throwaway GUARDRAIL_HOME, and prices the token
 * counts Fireworks reports with the list prices in src/lib/pricing.ts.
 *
 * Writes docs/savings.json and docs/SAVINGS.md. Never prints the API key.
 */
import { promises as fs, existsSync, mkdtempSync, rmSync, symlinkSync, copyFileSync } from "fs";
import os from "os";
import path from "path";
import { runCheck } from "../src/lib/check";
import { isKeyConfigured, resolveModel } from "../src/lib/llm";
import { FABLE_5_2, FIREWORKS_PRICES, OPUS_5_5, PRICES_READ_ON, comparisonFor, formatUsd, priceFor, usdFor } from "../src/lib/pricing";

const N = Number(process.env.SAVINGS_N ?? 5);
const ROOT = process.cwd();

const EXAMPLES = [
  { id: "01-annual-contract-adt-monitoring", intent: "buy me the cheapest home security monitoring plan" },
  { id: "02-free-trial-coursera-plus", intent: "start the Coursera Plus monthly free trial" },
  { id: "03-one-time-purchase-pragprog", intent: "buy the Pragmatic Programmer ebook" },
];

type Run = {
  example: string;
  run: number;
  model: string | null;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  usd: number;
  fable_usd: number;
  opus_usd: number;
  error?: string;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

async function main() {
  const home = mkdtempSync(path.join(os.tmpdir(), "guardrail-savings-"));
  if (existsSync(path.join(ROOT, ".env.local"))) symlinkSync(path.join(ROOT, ".env.local"), path.join(home, ".env.local"));
  if (existsSync(path.join(ROOT, "rules.json"))) copyFileSync(path.join(ROOT, "rules.json"), path.join(home, "rules.json"));
  process.env.GUARDRAIL_HOME = home;
  const { ensureEnv } = await import("../src/lib/env");
  ensureEnv();
  if (!isKeyConfigured()) {
    console.error("FIREWORKS_API_KEY is not set. Add it to .env.local (see .env.example), then run again.");
    rmSync(home, { recursive: true, force: true });
    process.exit(2);
  }

  const startedAt = new Date();
  const runs: Run[] = [];
  console.log(`Model: ${resolveModel()} · ${EXAMPLES.length} examples x ${N} live runs\n`);
  for (const ex of EXAMPLES) {
    const raw = await fs.readFile(path.join(ROOT, "examples", `${ex.id}.txt`), "utf8");
    const text = raw.split("\n").filter((l) => !l.startsWith("#")).join("\n").trim();
    for (let run = 1; run <= N; run++) {
      try {
        const r = await runCheck({ pageText: text, intent: ex.intent }, { source: "demo", log: false });
        if (!r.cost) throw new Error("no cost (unknown model or no usage reported)");
        runs.push({
          example: ex.id,
          run,
          model: r.model,
          input_tokens: r.cost.input_tokens,
          cached_tokens: r.cost.cached_tokens,
          output_tokens: r.cost.output_tokens,
          usd: r.cost.usd,
          fable_usd: comparisonFor(r.cost, FABLE_5_2).usd,
          opus_usd: comparisonFor(r.cost, OPUS_5_5).usd,
        });
        process.stdout.write(".");
      } catch (err) {
        runs.push({ example: ex.id, run, model: null, input_tokens: 0, cached_tokens: 0, output_tokens: 0, usd: 0, fable_usd: 0, opus_usd: 0, error: err instanceof Error ? err.message : String(err) });
        process.stdout.write("x");
      }
    }
  }
  rmSync(home, { recursive: true, force: true });
  console.log("\n");

  const ok = runs.filter((r) => !r.error);
  if (ok.length === 0) {
    console.error("No run succeeded; nothing written.");
    process.exit(1);
  }
  // The multiple uses the normal input rate on BOTH sides, so caching never inflates it.
  const fwUncached = (r: Run) => {
    const p = priceFor(r.model ?? "");
    return p ? usdFor(r, p, { useCachedRate: false }) : 0;
  };
  const row = (label: string, rs: Run[]) => {
    const per = mean(rs.map((r) => r.usd));
    const fable = mean(rs.map((r) => r.fable_usd));
    const opus = mean(rs.map((r) => r.opus_usd));
    const fwU = mean(rs.map(fwUncached));
    const times = (x: number) => (fwU > 0 ? Number((x / fwU).toFixed(1)) : null);
    return {
      label,
      runs: rs.length,
      input_tokens: Math.round(mean(rs.map((r) => r.input_tokens))),
      cached_tokens: Math.round(mean(rs.map((r) => r.cached_tokens))),
      output_tokens: Math.round(mean(rs.map((r) => r.output_tokens))),
      usd_per_check: per,
      fable_usd_per_check: fable,
      opus_usd_per_check: opus,
      times_cheaper_than_fable: times(fable),
      times_cheaper_than_opus: times(opus),
    };
  };
  const rows = EXAMPLES.map((ex) => row(ex.id, ok.filter((r) => r.example === ex.id))).filter((r) => r.runs > 0);
  const all = row("all checks", ok);
  const scale = (usd: number) => ({ per_1k: usd * 1_000, per_1m: usd * 1_000_000 });

  const out = {
    generated_at: startedAt.toISOString(),
    prices_read_on: PRICES_READ_ON,
    model: resolveModel(),
    runs_per_example: N,
    runs_ok: ok.length,
    runs_failed: runs.length - ok.length,
    prices_usd_per_1m_tokens: {
      fireworks: FIREWORKS_PRICES,
      comparison_headline: FABLE_5_2,
      comparison_also: OPUS_5_5,
    },
    per_example: rows,
    overall: { ...all, fireworks: scale(all.usd_per_check), fable: scale(all.fable_usd_per_check), opus: scale(all.opus_usd_per_check) },
    runs,
  };
  await fs.writeFile(path.join(ROOT, "docs", "savings.json"), JSON.stringify(out, null, 2) + "\n");

  const tok = (n: number) => n.toLocaleString("en-US");
  const table = [
    "| Example | Input tokens (cached) | Output tokens | Cost per check, Fireworks | Same tokens, Fable 5.2 | Same tokens, Opus 5.5 | Times cheaper (Fable / Opus) |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...[...rows, all].map(
      (r) =>
        `| ${r.label} | ${tok(r.input_tokens)} (${tok(r.cached_tokens)}) | ${tok(r.output_tokens)} | ${formatUsd(r.usd_per_check)} | ${formatUsd(r.fable_usd_per_check)} | ${formatUsd(r.opus_usd_per_check)} | ${r.times_cheaper_than_fable ?? "n/a"}x / ${r.times_cheaper_than_opus ?? "n/a"}x |`
    ),
  ].join("\n");
  const scaleTable = [
    "| Checks | Fireworks | Same tokens on Claude Fable 5.2 | Same tokens on Claude Opus 5.5 |",
    "|---:|---:|---:|---:|",
    `| 1,000 | ${formatUsd(out.overall.fireworks.per_1k)} | ${formatUsd(out.overall.fable.per_1k)} | ${formatUsd(out.overall.opus.per_1k)} |`,
    `| 1,000,000 | ${formatUsd(out.overall.fireworks.per_1m)} | ${formatUsd(out.overall.fable.per_1m)} | ${formatUsd(out.overall.opus.per_1m)} |`,
  ].join("\n");
  console.log(table + "\n\n" + scaleTable + "\n");

  const md = `# What a check costs

Measured ${startedAt.toISOString().slice(0, 10)} with \`npm run savings\`: the three saved examples in \`examples/\`, ${N} live runs each, through the real check pipeline (\`runCheck\`) on Fireworks (\`${out.model}\`). ${ok.length} runs succeeded, ${out.runs_failed} failed. Raw numbers: [savings.json](savings.json).

## Why two Claude models

Claude Fable 5.2 is Anthropic's top model, so it is the headline. Claude Opus 5.5 sits right next to it at half Fable's list prices, so nobody can say we picked the most expensive model to look good; Opus 5.5 is also the model much of this project was coded with. Guardrail runs its checks on neither: every check runs on Fireworks.

## Method

- Token counts are the ones Fireworks returns on every response (\`usage.prompt_tokens\`, \`usage.completion_tokens\`, \`usage.prompt_tokens_details.cached_tokens\`), summed over every billed attempt in the check, retries and fallback included, each priced at its own model.
- Fireworks cost: uncached input at the input rate, cached input at the cached rate, output at the output rate.
- Claude Fable 5.2 and Claude Opus 5.5: the same token counts at each model's list prices, every input token at the normal input rate.
- "Times cheaper" prices every input token at the normal input rate on both sides, so Fireworks' caching never inflates it.

## Results (mean per check)

${table}

## At scale

${scaleTable}

## Prices (USD per 1M tokens, read ${PRICES_READ_ON})

| Model | Input | Cached input | Output | Source |
|---|---:|---:|---:|---|
${Object.values(FIREWORKS_PRICES)
  .map((p) => `| ${p.label} (Fireworks) | ${p.input} | ${p.cached_input ?? "n/a"} | ${p.output} | ${p.source} |`)
  .join("\n")}
| ${FABLE_5_2.label} | ${FABLE_5_2.input} | not used | ${FABLE_5_2.output} | ${FABLE_5_2.source} |
| ${OPUS_5_5.label} | ${OPUS_5_5.input} | not used | ${OPUS_5_5.output} | ${OPUS_5_5.source} |

## Limits

- These are list prices, not an invoice.
- The same token counts are assumed for both Claude models. Claude's tokenizer produces more tokens for the same text, so the real Claude cost would likely be higher.
- We did not run the checks on either Claude model or compare their quality.
- This is the model cost only: no hosting, fetching or other infrastructure.
`;
  await fs.writeFile(path.join(ROOT, "docs", "SAVINGS.md"), md);
  console.log("Wrote docs/savings.json and docs/SAVINGS.md");
}

void main();
