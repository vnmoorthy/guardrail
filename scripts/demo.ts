/**
 * npm run demo — run Guardrail over the three saved example snapshots and
 * print the verdicts. Uses snapshots so the demo never depends on a live
 * site, but exercises the exact same path as the API: LLM extraction with
 * evidence quotes, then the deterministic rules engine.
 */
import { promises as fs } from "fs";
import path from "path";
import { runCheck } from "../src/lib/check";

const EXAMPLES_DIR = path.join(process.cwd(), "examples");

const EXPECTED: Record<string, string> = {
  "01-adobe-creative-cloud.txt": "BLOCK",
  "02-free-trial-audible.txt": "ASK",
  "03-one-time-purchase-pragprog.txt": "ALLOW",
};

const INTENTS: Record<string, string> = {
  "01-adobe-creative-cloud.txt": "buy me the cheapest Photoshop plan",
  "02-free-trial-audible.txt": "sign up for Audible to listen to audiobooks",
  "03-one-time-purchase-pragprog.txt": "buy the Pragmatic Programmer ebook",
};

function stripHeader(text: string): string {
  return text
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n")
    .trim();
}

async function main() {
  const files = Object.keys(EXPECTED);
  let passed = 0;
  let failed = 0;

  for (const file of files) {
    const raw = await fs.readFile(path.join(EXAMPLES_DIR, file), "utf8");
    const pageText = stripHeader(raw);
    process.stdout.write(`\n=== ${file} ===\n`);
    try {
      const result = await runCheck(
        { pageText, intent: INTENTS[file] },
        { log: false }
      );
      for (const r of result.reasons.slice(0, 6)) {
        console.log(
          `  [${r.severity.toUpperCase().padEnd(4)}] ${r.message}${r.evidence ? `\n         evidence: "${r.evidence}"` : ""}`
        );
      }
      const expected = EXPECTED[file];
      const ok = result.decision === expected;
      console.log(
        `  DECISION: ${result.decision} (${result.latency_ms} ms) — expected ${expected} — ${ok ? "PASS" : "FAIL"}`
      );
      ok ? passed++ : failed++;
    } catch (err) {
      failed++;
      console.log(`  ERROR: ${err instanceof Error ? err.message : err}`);
    }
  }

  console.log(
    `\n${passed}/${passed + failed} examples produced the expected verdict.`
  );
  process.exit(failed === 0 ? 0 : 1);
}

main();
