/**
 * npm run demo — run Guardrail over the three saved example snapshots and
 * print a verdict table. Uses snapshots so the demo never depends on a live
 * site, but exercises the exact same path as the API: LLM extraction with
 * evidence quotes, then the deterministic rules engine. Demo checks are not
 * written to the activity log.
 */
import { promises as fs } from "fs";
import path from "path";
import { runCheck } from "../src/lib/check";
import { ensureEnv } from "../src/lib/env";
import { isKeyConfigured } from "../src/lib/llm";
import type { CheckResult } from "../src/lib/types";

const EXAMPLES_DIR = path.join(process.cwd(), "examples");

const EXAMPLES: { file: string; intent: string; expected: CheckResult["decision"] }[] = [
  { file: "01-annual-contract-adt-monitoring.txt", intent: "buy me the cheapest home security monitoring plan", expected: "BLOCK" },
  { file: "02-free-trial-coursera-plus.txt", intent: "start the Coursera Plus monthly free trial", expected: "ASK" },
  { file: "03-one-time-purchase-pragprog.txt", intent: "buy the Pragmatic Programmer ebook", expected: "ALLOW" },
];

/** Snapshot files start with "# key: value" metadata lines; the rest is page text. */
function stripHeader(text: string): string {
  return text
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n")
    .trim();
}

function cell(s: string, width: number): string {
  const clean = s.replace(/\s+/g, " ");
  return clean.length > width ? clean.slice(0, width - 1) + "…" : clean.padEnd(width);
}

async function main() {
  ensureEnv();
  if (!isKeyConfigured()) {
    console.error(
      "FIREWORKS_API_KEY is not set. Add it to .env.local (see .env.example), then run npm run demo again."
    );
    process.exit(2);
  }

  const rows: string[][] = [];
  let failed = 0;
  for (const ex of EXAMPLES) {
    const pageText = stripHeader(await fs.readFile(path.join(EXAMPLES_DIR, ex.file), "utf8"));
    process.stdout.write(`Checking ${ex.file}…\n`);
    try {
      const r = await runCheck({ pageText, intent: ex.intent }, { log: false, source: "demo" });
      const top =
        r.reasons.find((x) => x.severity === "block") ??
        r.reasons.find((x) => x.severity === "ask");
      const within = `Within your rules: $${r.costs.due_today ?? 0} today${
        r.costs.recurring !== null
          ? `, then $${r.costs.recurring} ${r.costs.billing_period ?? "recurring"}`
          : ", one-time"
      }`;
      const ok = r.decision === ex.expected;
      if (!ok) failed++;
      rows.push([
        ex.file.replace(/\.txt$/, ""),
        `${r.decision === "ASK" ? "ASK ME" : r.decision}${ok ? "" : ` (expected ${ex.expected})`}`,
        top?.message ?? within,
        `${r.latency_ms} ms`,
        ok ? "PASS" : "FAIL",
      ]);
    } catch (err) {
      failed++;
      rows.push([ex.file.replace(/\.txt$/, ""), "ERROR", err instanceof Error ? err.message : String(err), "—", "FAIL"]);
    }
  }

  const widths = [34, 22, 70, 9, 4];
  const header = ["Example", "Decision", "Top reason", "Latency", ""];
  const line = (r: string[]) => r.map((c, i) => cell(c, widths[i])).join("  ");
  console.log("\n" + line(header));
  console.log(widths.map((w) => "─".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
  console.log(`\n${EXAMPLES.length - failed}/${EXAMPLES.length} examples produced the expected verdict.`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
