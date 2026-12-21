import { applyControls, blockedHopReason, stoppedResult } from "./controls";
import { ensureEnv } from "./env";
import { GuardrailError, isGuardrailError } from "./errors";
import { fetchPage, htmlToReadableText, trimForLlm } from "./extract";
import { normaliseExtraction, quoteShowsAmount, verifyEvidence } from "./evidence";
import { AI_TEXT_CATCH, findInstructionsToAi } from "./injection";
import { extractTerms } from "./llm";
import { costOfCalls, type BilledCall } from "./pricing";
import { computeCosts, evaluate, exitTerms, planRows } from "./rules-engine";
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
 * The URL without its query string and fragment. Checkout URLs often carry
 * session tokens or email addresses, which must never reach the activity log.
 */
export function stripQueryAndHash(url: string): string {
  try {
    const u = new URL(url);
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return url.split(/[?#]/)[0] ?? "";
  }
}

/** Site label for a check made from page text an AI agent supplied itself. */
export const AGENT_TEXT_LABEL = "text supplied by the agent";

/**
 * The one end-to-end path every surface uses — API route, MCP server, demo.
 * Fetch (if needed) → LLM extraction → deterministic rules → verdict → log.
 *
 * Web and extension: if both `url` and `pageText` are given, the text wins
 * (it is what the user actually sees). MCP: an agent's text is unverified,
 * so the URL is always fetched first; the agent's text is used only when the
 * fetch fails or finds no price, it can never produce ALLOW, and the result
 * is labelled "text supplied by the agent" instead of the URL's site.
 */
export async function runCheck(
  req: CheckRequest,
  opts: { log?: boolean; source?: CheckSource } = {}
): Promise<CheckResult> {
  try {
    return await runCheckInner(req, opts);
  } catch (err) {
    if (err instanceof StopCheck) return err.result;
    throw err;
  }
}

/** Thrown to end a check early with a finished (BLOCK) result. */
class StopCheck extends Error {
  constructor(readonly result: CheckResult) {
    super("stopped by rules");
  }
}

async function runCheckInner(
  req: CheckRequest,
  opts: { log?: boolean; source?: CheckSource }
): Promise<CheckResult> {
  const start = Date.now();
  ensureEnv();
  const source = opts.source ?? req.source ?? "web";
  const supplied = req.pageText?.trim() ?? "";

  // Every URL the fetch visited (link + redirects). A blocked store anywhere
  // on the way is a BLOCK before the model is called; trust, the site shown
  // and the log use only the final page.
  const hops: string[] = [];
  const stopIfBlockedHop = async () => {
    const reason = blockedHopReason(hops, await loadRules());
    if (reason) {
      const last = hops[hops.length - 1];
      throw new StopCheck(await stoppedResult({ url: last, intent: req.intent }, reason, source, start, opts.log));
    }
  };
  const fetchText = async (url: string) => {
    let html: string;
    try {
      html = await fetchPage(url, { hops });
    } finally {
      await stopIfBlockedHop();
    }
    const text = htmlToReadableText(html);
    if (!text) {
      throw new GuardrailError(
        "fetch_failed",
        `${hostOf(url) ?? "That page"} has no readable text without JavaScript. Paste the page text instead, or use the Chrome extension.`
      );
    }
    return text;
  };

  let analysed: Analysis | undefined;
  let fromAgent = false;
  // Every billed model call in this check, including a first pass that was discarded.
  const billed: BilledCall[] = [];
  const analyse = async (text: string, r: CheckRequest) => {
    const a = await analyseText(text, r);
    billed.push(...a.calls);
    return a;
  };
  if (source === "mcp" && req.url) {
    try {
      analysed = await analyse(await fetchText(req.url), req);
    } catch (err) {
      if (!supplied || !isGuardrailError(err) || err.code !== "fetch_failed") throw err;
    }
    const noPrice =
      analysed &&
      analysed.extraction.price_today.value === null &&
      analysed.extraction.recurring_price.value === null;
    if (supplied && (!analysed || noPrice)) {
      analysed = await analyse(supplied, req);
      fromAgent = true;
    }
  } else {
    let pageText = supplied;
    if (!pageText && req.url) pageText = await fetchText(req.url);
    if (!pageText) {
      throw new GuardrailError("bad_input", "Provide a page URL or paste the page text.");
    }
    analysed = await analyse(pageText, req);
    fromAgent = source === "mcp";
  }
  if (!analysed) throw new GuardrailError("bad_input", "Provide a page URL or paste the page text.");

  const { extraction, model, llmMs, trimmed } = analysed;
  let { decision, reasons } = analysed;
  if (fromAgent) {
    reasons = [
      {
        rule: "evidence",
        severity: "ask",
        message:
          "These terms come from text the AI agent supplied, not from a page Guardrail read itself, so they can't be confirmed. Check the real checkout page before paying.",
        evidence: null,
      },
      ...reasons,
    ];
    if (decision === "ALLOW") decision = "ASK";
  }
  const costs = computeCosts(extraction);
  // The page actually judged: the last redirect hop when the URL was fetched.
  const finalUrl = hops.length > 0 && !fromAgent ? hops[hops.length - 1] : req.url;
  // Spending controls (monthly total, stores, bought before): src/lib/controls.ts.
  try {
    ({ decision, reasons } = await applyControls({ decision, reasons, costs, url: finalUrl }));
  } catch {
    console.error("Guardrail: could not apply spending controls");
  }
  const latency_ms = Date.now() - start;
  const cost = costOfCalls(billed);
  const site = fromAgent ? AGENT_TEXT_LABEL : hostOf(finalUrl);
  const url = fromAgent ? undefined : finalUrl;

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
        url: url ? stripQueryAndHash(url) : null,
        intent: req.intent ?? null,
        price_today: costs.due_today,
        recurring_price: costs.recurring,
        billing_period: costs.billing_period,
        currency: costs.currency,
        top_reason: top?.message ?? null,
        latency_ms,
        model,
        override_of: null,
        cost,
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
    cost,
    url,
    site,
    intent: req.intent,
    trial_days: extraction.trial_days.value,
    text_trimmed: trimmed,
    exit: exitTerms(extraction),
    plans: planRows(extraction),
  };
}

type Analysis = {
  extraction: Extraction;
  decision: Decision;
  reasons: Reason[];
  model: string;
  llmMs: number;
  trimmed: boolean;
  calls: BilledCall[];
};

/** LLM extraction + rules + evidence check for one page text. */
async function analyseText(pageText: string, req: CheckRequest): Promise<Analysis> {
  const { text, trimmed } = trimForLlm(pageText);
  const llm = await extractTerms(text, req.intent);
  const rules = await loadRules();
  const checked = applyEvidenceCheck(normaliseExtraction(llm.extraction, pageText), pageText, rules, req.max_price_usd);
  return { ...checked, model: llm.model, llmMs: llm.latency_ms, trimmed,
    // No usage list (an older or stubbed extractor): unknown, so no cost is shown.
    calls: llm.calls ?? [{ model: "unknown", input_tokens: 0, cached_tokens: 0, output_tokens: 0 }],
  };
}

/** Rules built from list items, whose quote the model may leave out. */
const LIST_RULES = new Set(["max_added_fees_percent", "pre_ticked_addons"]);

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
  let reasons: Reason[] = evaluated.reasons.map((r) =>
    (r.evidence && unverified.has(r.evidence)) || (!r.evidence && LIST_RULES.has(r.rule))
      ? { ...r, evidence: null, evidence_unverified: true as const }
      : r
  );
  const priceUnverified =
    unverifiedFields.has("price_today") || unverifiedFields.has("recurring_price");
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
  // Fixed patterns first; the model's own flag (with a quote that really is on
  // the page) catches phrasings the patterns miss.
  const injected =
    findInstructionsToAi(pageText) ??
    ex.other_catches.find((c) => c.name === AI_TEXT_CATCH && c.quote && !unverified.has(c.quote))?.quote;
  if (injected) {
    reasons = reasons.filter((r) => !(r.rule === "other_catches" && r.message === AI_TEXT_CATCH));
    reasons.unshift({
      rule: "page_instructions",
      severity: "ask",
      message:
        "This page contains text aimed at AI tools, which can be an attempt to hide its terms. Read the full terms yourself before paying.",
      evidence: injected,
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
    ...(ex.refund_window ? { refund_window: unverifiedFields.has("refund_window") ? { ...ex.refund_window, quote: null } : ex.refund_window } : {}),
    ...(ex.plans
      ? {
          plans: ex.plans.filter(
            (p) => p.quote && !unverified.has(p.quote) && p.price !== null && quoteShowsAmount(p.price, p.quote)
          ),
        }
      : {}),
    // Fees and catches whose quote is a template placeholder or not on the page lose the quote.
    added_fees: ex.added_fees.map((f) => (unverified.has(f.quote) ? { ...f, quote: "" } : f)),
    other_catches: ex.other_catches.filter((c) => !unverified.has(c.quote)),
  };
  return { extraction, decision, reasons };
}
