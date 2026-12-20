import { ensureEnv } from "./env";
import { fetchPage, htmlToReadableText } from "./extract";
import { extractTerms } from "./llm";
import { evaluate } from "./rules-engine";
import { loadRules, logPurchase } from "./store";
import type { CheckRequest, CheckResult } from "./types";

/**
 * The one end-to-end path every surface uses — API route, MCP server, demo.
 * Fetch (if needed) → LLM extraction → deterministic rules → verdict.
 */
export async function runCheck(
  req: CheckRequest,
  opts: { max_price_usd?: number; log?: boolean } = {}
): Promise<CheckResult> {
  const start = Date.now();
  ensureEnv();
  if (!req.url && !req.pageText) {
    throw new Error("Provide either `url` or `pageText`.");
  }

  let pageText = req.pageText ?? "";
  if (!pageText && req.url) {
    pageText = htmlToReadableText(await fetchPage(req.url));
  }
  if (!pageText.trim()) {
    throw new Error("No readable text found on the page.");
  }

  const extraction = await extractTerms(pageText, req.intent);
  const savedRules = await loadRules();
  const rules = req.rules ? { ...savedRules, ...req.rules } : savedRules;
  const { decision, reasons } = evaluate(extraction, rules, {
    max_price_usd: opts.max_price_usd,
  });

  const result: CheckResult = {
    decision,
    reasons,
    extraction,
    latency_ms: Date.now() - start,
    url: req.url,
    intent: req.intent,
    trial_days: extraction.trial_days.value,
  };

  if (opts.log !== false) {
    try {
      await logPurchase({
        timestamp: new Date().toISOString(),
        decision,
        url: req.url,
        intent: req.intent,
        price_today: extraction.price_today.value,
        recurring_price: extraction.recurring_price.value,
      });
    } catch {
      /* logging must never fail a check */
    }
  }
  return result;
}
