import { evaluate } from "@/lib/rules-engine";
import type { Decision, Extraction, Reason, Rules } from "@/lib/types";
import saved from "./saved-extractions.json";

/**
 * One real check of each saved example, recorded by
 * scripts/save-example-extractions.ts (model output after the evidence check).
 * The preview re-runs only the deterministic rules engine on it: no model call,
 * nothing written.
 */
export type SavedExtraction = {
  id: string;
  title: string;
  intent: string;
  sourceUrl: string | null;
  checkedAt: string;
  model: string;
  decisionUnderDefaults: Decision;
  extraction: Extraction;
  /** Reasons from the evidence and hidden-instruction checks; they don't depend on the rules. */
  fixedReasons: Reason[];
};

export const SAVED_EXTRACTIONS = saved as unknown as SavedExtraction[];

const RANK: Record<Decision, number> = { ALLOW: 0, ASK: 1, BLOCK: 2 };

export function judge(s: SavedExtraction, rules: Rules): { decision: Decision; reasons: Reason[] } {
  const r = evaluate(s.extraction, rules);
  const reasons = [...s.fixedReasons, ...r.reasons];
  const fixed: Decision = s.fixedReasons.some((x) => x.severity === "ask") ? "ASK" : "ALLOW";
  const decision = RANK[fixed] > RANK[r.decision] ? fixed : r.decision;
  return { decision, reasons };
}

export function topReason(reasons: Reason[]): Reason | null {
  return reasons.find((r) => r.severity === "block") ?? reasons.find((r) => r.severity === "ask") ?? null;
}

export function siteOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
