/**
 * npm run bench (or: npx tsx scripts/bench.ts) — latency and decision-stability
 * benchmark over the three saved examples, N sequential live calls each.
 *
 * Runs the exact production check pipeline (runCheck: evidence verification,
 * injection scan, deterministic rules) against the live Fireworks model. Uses
 * a throwaway GUARDRAIL_HOME (temp dir with symlinked .env.local and a copy of
 * rules.json) so the real activity log and saved rules are never touched.
 *
 * Raw results are written to docs/benchmark.json.
 */
import { promises as fs, existsSync, mkdtempSync, rmSync, symlinkSync, copyFileSync } from "fs";
import os from "os";
import path from "path";
import { runCheck } from "../src/lib/check";
import { isKeyConfigured, resolveModel } from "../src/lib/llm";
import type { CheckResult } from "../src/lib/types";

const N = Number(process.env.BENCH_N ?? 10);
const REPO_ROOT = process.cwd();
const EXAMPLES_DIR = path.join(REPO_ROOT, "examples");
const OUT_FILE = path.join(REPO_ROOT, "docs", "benchmark.json");

const EXAMPLES: { id: string; file: string; intent: string; expected: CheckResult["decision"] }[] = [
  {
    id: "01-annual-contract-adt-monitoring",
    file: "01-annual-contract-adt-monitoring.txt",
    intent: "buy me the cheapest home security monitoring plan",
    expected: "BLOCK",
  },
  {
    id: "02-free-trial-coursera-plus",
    file: "02-free-trial-coursera-plus.txt",
    intent: "start the Coursera Plus monthly free trial",
    expected: "ASK",
  },
  {
    id: "03-one-time-purchase-pragprog",
    file: "03-one-time-purchase-pragprog.txt",
    intent: "buy the Pragmatic Programmer ebook",
    expected: "ALLOW",
  },
];

/** Snapshot files start with "# key: value" metadata lines; the rest is page text. */
function stripHeader(text: string): string {
  return text
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n")
    .trim();
}

/** Nearest-rank percentile on an ascending-sorted array (no interpolation). */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

function stats(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return {
    n: s.length,
    min: s[0] ?? 0,
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    max: s[s.length - 1] ?? 0,
    mean: s.length ? Math.round(sum / s.length) : 0,
  };
}

type RunRecord = {
  run: number;
  example: string;
  expected: CheckResult["decision"];
  decision: CheckResult["decision"] | null;
  matched: boolean;
  total_latency_ms: number | null;
  llm_latency_ms: number | null;
  model: string | null;
  text_trimmed: boolean | null;
  error: string | null;
};

function makeIsolatedHome(): string {
  const home = mkdtempSync(path.join(os.tmpdir(), "guardrail-bench-"));
  const envSrc = path.join(REPO_ROOT, ".env.local");
  if (existsSync(envSrc)) symlinkSync(envSrc, path.join(home, ".env.local"));
  const rulesSrc = path.join(REPO_ROOT, "rules.json");
  if (existsSync(rulesSrc)) copyFileSync(rulesSrc, path.join(home, "rules.json"));
  return home;
}

async function main() {
  const home = makeIsolatedHome();
  process.env.GUARDRAIL_HOME = home;

  const startedAt = new Date();
  const pageTexts = new Map<string, string>();
  for (const ex of EXAMPLES) {
    pageTexts.set(ex.id, stripHeader(await fs.readFile(path.join(EXAMPLES_DIR, ex.file), "utf8")));
  }

  const { ensureEnv } = await import("../src/lib/env");
  ensureEnv();
  if (!isKeyConfigured()) {
    console.error(
      "FIREWORKS_API_KEY is not set. Add it to .env.local (see .env.example), then run the benchmark again."
    );
    rmSync(home, { recursive: true, force: true });
    process.exit(2);
  }

  const model = resolveModel();
  console.log(`Benchmarking ${EXAMPLES.length} examples x N=${N} sequential live runs`);
  console.log(`Model: ${model}`);
  console.log(`Isolated GUARDRAIL_HOME: ${home}\n`);

  const records: RunRecord[] = [];
  for (const ex of EXAMPLES) {
    process.stdout.write(`${ex.id}\n`);
    for (let run = 1; run <= N; run++) {
      try {
        // log defaults to true: exercises the full pipeline including logging,
        // into the isolated home only.
        const r = await runCheck(
          { pageText: pageTexts.get(ex.id)!, intent: ex.intent },
          { source: "demo" }
        );
        const rec: RunRecord = {
          run,
          example: ex.id,
          expected: ex.expected,
          decision: r.decision,
          matched: r.decision === ex.expected,
          total_latency_ms: r.latency_ms,
          llm_latency_ms: r.llm_latency_ms,
          model: r.model,
          text_trimmed: r.text_trimmed,
          error: null,
        };
        records.push(rec);
        process.stdout.write(
          `  run ${String(run).padStart(2)}/${N}: ${r.decision}${rec.matched ? "" : ` (expected ${ex.expected})`} total=${r.latency_ms}ms llm=${r.llm_latency_ms}ms\n`
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        records.push({
          run,
          example: ex.id,
          expected: ex.expected,
          decision: null,
          matched: false,
          total_latency_ms: null,
          llm_latency_ms: null,
          model: null,
          text_trimmed: null,
          error: message,
        });
        process.stdout.write(`  run ${String(run).padStart(2)}/${N}: ERROR ${message}\n`);
      }
    }
  }

  const ok = records.filter((r) => r.total_latency_ms !== null);
  const perExample = EXAMPLES.map((ex) => {
    const rs = records.filter((r) => r.example === ex.id);
    const okRs = rs.filter((r) => r.total_latency_ms !== null);
    const decisions: Record<string, number> = {};
    for (const r of rs) {
      const key = r.decision ?? "ERROR";
      decisions[key] = (decisions[key] ?? 0) + 1;
    }
    return {
      id: ex.id,
      file: ex.file,
      intent: ex.intent,
      expected: ex.expected,
      runs: rs.length,
      errors: rs.length - okRs.length,
      matched_expected: rs.filter((r) => r.matched).length,
      decisions,
      total_latency_ms: stats(okRs.map((r) => r.total_latency_ms!)),
      llm_latency_ms: stats(okRs.map((r) => r.llm_latency_ms!)),
    };
  });

  const cpus = os.cpus();
  const out = {
    meta: {
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      model,
      runs_per_example: N,
      sequential: true,
      percentiles: "nearest-rank on the sorted sample (no interpolation)",
      pipeline: "runCheck (fetch skipped: saved example text → LLM extraction → evidence check → injection scan → rules → log)",
      temperature: 0,
      reasoning_effort: process.env.FIREWORKS_REASONING_EFFORT ?? "low",
      machine: {
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        cpu: cpus[0]?.model ?? "unknown",
        cpu_count: cpus.length,
        total_memory_gb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
        node: process.version,
      },
    },
    overall: {
      runs: records.length,
      errors: records.length - ok.length,
      matched_expected: records.filter((r) => r.matched).length,
      total_latency_ms: stats(ok.map((r) => r.total_latency_ms!)),
      llm_latency_ms: stats(ok.map((r) => r.llm_latency_ms!)),
    },
    per_example: perExample,
    runs: records,
  };

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(out, null, 2) + "\n");

  // Confirm the real activity log was untouched, then remove the isolated home.
  const isolatedLog = path.join(home, "data", "activity_log.json");
  const isolatedEntries = existsSync(isolatedLog)
    ? (JSON.parse(await fs.readFile(isolatedLog, "utf8")) as unknown[]).length
    : 0;
  rmSync(home, { recursive: true, force: true });

  console.log("\nExample                              p50    p95    min    max   matched");
  for (const e of perExample) {
    const t = e.total_latency_ms;
    console.log(
      `${e.id.padEnd(36)} ${String(t.p50).padStart(5)}  ${String(t.p95).padStart(5)}  ${String(t.min).padStart(5)}  ${String(t.max).padStart(5)}   ${e.matched_expected}/${e.runs}`
    );
  }
  const o = out.overall;
  console.log(
    `${"overall".padEnd(36)} ${String(o.total_latency_ms.p50).padStart(5)}  ${String(o.total_latency_ms.p95).padStart(5)}  ${String(o.total_latency_ms.min).padStart(5)}  ${String(o.total_latency_ms.max).padStart(5)}   ${o.matched_expected}/${o.runs}`
  );
  console.log(`\nIsolated log entries written: ${isolatedEntries} (removed with temp home)`);
  console.log(`Wrote ${path.relative(REPO_ROOT, OUT_FILE)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
