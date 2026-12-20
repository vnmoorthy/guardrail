import { ensureEnv } from "./env";
import { GuardrailError, isGuardrailError } from "./errors";
import { fetchPage, htmlToReadableText, trimForLlm } from "./extract";
import { normaliseExtraction, verifyEvidence } from "./evidence";
import { extractTerms } from "./llm";
import { computeCosts, evaluate } from "./rules-engine";
import { appendLog, loadRules } from "./store";
import type {
  CheckRequest,
  CheckResult,
  CheckSource,
  Decision,
  Extraction,
  Reason,
  Rules,
} from "./types";

function hostOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/**
 * The one end-to-end path every surface uses — API route, MCP server, demo.
 * Fetch (if needed) → LLM extraction → deterministic rules → verdict → log.
 *
 * If both `url` and `pageText` are given, the text wins (it is what the user
 * actually sees, e.g. from the extension). If only a URL is given and it
 * cannot be fetched, a GuardrailError("fetch_failed") explains what to do.
 */
export async function runCheck(
  req: CheckRequest,
  opts: { log?: boolean; source?: CheckSource } = {}
): Promise<CheckResult> {
  const start = Date.now();
  ensureEnv();
  const source = opts.source ?? req.source ?? "web";

  let pageText = req.pageText?.trim() ?? "";
  if (!pageText && req.url) {
    pageText = htmlToReadableText(await fetchPage(req.url));
    if (!pageText) {
      throw new GuardrailError(
        "fetch_failed",
        `${hostOf(req.url) ?? "That page"} has no readable text without JavaScript. Paste the page text instead, or use the Chrome extension.`
      );
    }
  }
  if (!pageText) {
    throw new GuardrailError("bad_input", "Provide a page URL or paste the page text.");
  }

  const { text, trimmed } = trimForLlm(pageText);
  const llm = await extractTerms(text, req.intent);
  const { model, latency_ms: llmMs } = llm;
  const rules = await loadRules();
  const { extraction, decision, reasons } = applyEvidenceCheck(
    normaliseExtraction(llm.extraction),
    pageText,
    rules,
    req.max_price_usd
  );
  const costs = computeCosts(extraction);
  const latency_ms = Date.now() - start;
  const site = hostOf(req.url);

  let id = "";
  if (opts.log !== false) {
    try {
      const top =
        reasons.find((r) => r.severity === "block") ??
        reasons.find((r) => r.severity === "ask") ??
        null;
      const entry = await appendLog({
        kind: "check",
        source,
        decision,
        site: site ?? null,
        url: req.url ?? null,
        intent: req.intent ?? null,
        price_today: costs.due_today,
        recurring_price: costs.recurring,
        billing_period: costs.billing_period,
        top_reason: top?.message ?? null,
        latency_ms,
        model,
        override_of: null,
      });
      id = entry.id;
    } catch (err) {
      // Logging must never fail a check.
      if (!isGuardrailError(err)) console.error("Guardrail: could not write activity log");
    }
  }

  return {
    id,
    decision,
    reasons,
    extraction,
    costs,
    latency_ms,
    llm_latency_ms: llmMs,
    model,
    url: req.url,
    site,
    intent: req.intent,
    trial_days: extraction.trial_days.value,
    text_trimmed: trimmed,
  };
}

/**
 * Evaluate the rules, then hold the model to its evidence: a reason whose
 * quote is not on the page loses the quote and is flagged, and a price we
 * cannot find on the page can never produce ALLOW.
 */
export function applyEvidenceCheck(
  ex: Extraction,
  pageText: string,
  rules: Rules,
  maxPriceUsd?: number
): { extraction: Extraction; decision: Decision; reasons: Reason[] } {
  const { unverified, unverifiedFields } = verifyEvidence(ex, pageText);
  const evaluated = evaluate(ex, rules, { max_price_usd: maxPriceUsd });
  let decision = evaluated.decision;
  const reasons: Reason[] = evaluated.reasons.map((r) =>
    r.evidence && unverified.has(r.evidence)
      ? { ...r, evidence: null, evidence_unverified: true as const }
      : r
  );
  const priceUnverified =
    unverifiedFields.has("price_today") ||
    (ex.price_today.value === null && unverifiedFields.has("recurring_price"));
  if (priceUnverified) {
    reasons.push({
      rule: "evidence",
      severity: "ask",
      message:
        "Guardrail couldn't find the quoted price on the page, so it can't confirm what you'll pay. Check the total yourself.",
      evidence: null,
      evidence_unverified: true,
    });
    if (decision === "ALLOW") decision = "ASK";
  }
  const strip = <T extends { value: unknown; quote: string | null }>(f: T): T =>
    f.quote && unverified.has(f.quote) ? { ...f, quote: null } : f;
  const extraction: Extraction = {
    ...ex,
    price_today: strip(ex.price_today),
    recurring_price: strip(ex.recurring_price),
    billing_period: strip(ex.billing_period),
    trial_converts_on_or_after: strip(ex.trial_converts_on_or_after),
    trial_days: strip(ex.trial_days),
    commitment_months: strip(ex.commitment_months),
    early_termination_fee: strip(ex.early_termination_fee),
    cancel_method: strip(ex.cancel_method),
    auto_renew: strip(ex.auto_renew),
  };
  return { extraction, decision, reasons };
}
