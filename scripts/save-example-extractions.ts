/**
 * npx tsx scripts/save-example-extractions.ts — records one real check of each
 * saved example (examples/*.txt) so the Rules page can preview how those pages
 * would fare under unsaved rules without calling the model again.
 *
 * Runs the production pipeline (runCheck: LLM extraction → evidence check →
 * injection scan → rules) once per example, in a throwaway GUARDRAIL_HOME so
 * the real activity log and saved rules are never touched, with log: false.
 * Writes src/components/rules/saved-extractions.json.
 */
import { existsSync, mkdtempSync, rmSync, symlinkSync, copyFileSync, promises as fs } from "fs";
import os from "os";
import path from "path";

const REPO_ROOT = process.cwd();
const OUT = path.join(REPO_ROOT, "src", "components", "rules", "saved-extractions.json");

async function main() {
  const home = mkdtempSync(path.join(os.tmpdir(), "guardrail-extract-"));
  const envSrc = path.join(REPO_ROOT, ".env.local");
  if (existsSync(envSrc)) symlinkSync(envSrc, path.join(home, ".env.local"));
  copyFileSync(path.join(REPO_ROOT, "rules.json"), path.join(home, "rules.json"));
  symlinkSync(path.join(REPO_ROOT, "examples"), path.join(home, "examples"));
  process.env.GUARDRAIL_HOME = home;
  try {
    const { runCheck } = await import("../src/lib/check");
    const { loadExamples } = await import("../src/lib/examples");
    const examples = await loadExamples();
    const out = [];
    for (const ex of examples) {
      const r = await runCheck({ pageText: ex.text, intent: ex.intent || undefined }, { log: false, source: "demo" });
      // Reasons added by the evidence/injection checks don't depend on the rules.
      const fixedReasons = r.reasons.filter((x) => x.rule === "evidence" || x.rule === "page_instructions");
      out.push({
        id: ex.id,
        title: ex.title,
        intent: ex.intent,
        sourceUrl: ex.sourceUrl,
        fetchedAt: ex.fetchedAt,
        checkedAt: new Date().toISOString(),
        model: r.model,
        decisionUnderDefaults: r.decision,
        extraction: r.extraction,
        fixedReasons,
      });
      console.log(`${ex.id}: ${r.decision}`);
    }
    await fs.mkdir(path.dirname(OUT), { recursive: true });
    await fs.writeFile(OUT, JSON.stringify(out, null, 2) + "\n");
    console.log(`Wrote ${path.relative(REPO_ROOT, OUT)}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
