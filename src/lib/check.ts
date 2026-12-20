import { ensureEnv } from "./env";
import { GuardrailError, isGuardrailError } from "./errors";
import { fetchPage, htmlToReadableText, trimForLlm } from "./extract";
import { extractTerms } from "./llm";
import { computeCosts, evaluate } from "./rules-engine";
import { appendLog, loadRules } from "./store";
import type { CheckRequest, CheckResult, CheckSource } from "./types";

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
  const { extraction, model, latency_ms: llmMs } = await extractTerms(text, req.intent);
  const savedRules = await loadRules();
  const rules = req.rules ? { ...savedRules, ...req.rules } : savedRules;
  const { decision, reasons } = evaluate(extraction, rules, {
    max_price_usd: req.max_price_usd,
  });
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
