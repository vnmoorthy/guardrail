/**
 * Spending controls: the monthly total of confirmed purchases, blocked and
 * trusted stores, the agent pause and "bought before?". Plain code, no LLM.
 *
 * - precheck() runs before any page fetch or model call (blocked store,
 *   paused agents) and is called by the API route and the MCP server.
 * - applyControls() runs right after the verdict is computed in runCheck.
 *
 * Only purchases the user confirmed ("I bought this") are counted. Nothing
 * here knows what was really spent, so nothing here may call it "spent".
 */
import { zeroCost } from "./pricing";
import { getDomain } from "tldts";
import { GuardrailError } from "./errors";
import { formatAmount } from "./rules-engine";
import { RULES_UNREADABLE_MESSAGE, appendLog, isRulesUnreadable, loadRules, readLog, type LogEntry } from "./store";
import {
  MAX_STORES,
  type CheckRequest,
  type CheckResult,
  type CheckSource,
  type CostSummary,
  type Decision,
  type Extraction,
  type Reason,
  type Rules,
} from "./types";

/* ---------- Stores ---------- */

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Lower-case hostname without a trailing dot, or "" for anything that isn't a DNS name. */
function cleanHost(hostname: string): string {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.includes(":") || h.startsWith("[") || IPV4.test(h)) return "";
  const labels = h.split(".");
  if (labels.length < 2 || labels.some((l) => !l || !/^[a-z0-9-]+$/.test(l))) return "";
  return h;
}

/**
 * The registrable domain of a hostname from the Public Suffix List, private
 * domains included (tldts): "shop.adt.com" → "adt.com", "www.example.co.uk"
 * → "example.co.uk", "alice.myshopify.com" → "alice.myshopify.com" (each
 * Shopify shop is its own store), "x.com.co" → "x.com.co". null for IP
 * addresses, single labels and bare public suffixes ("myshopify.com", "co.uk").
 * Exact-label based, so "adt.com.evil.io" → "evil.io".
 */
export function registrableDomain(hostname: string): string | null {
  const h = cleanHost(hostname);
  if (!h) return null;
  return getDomain(h, { allowPrivateDomains: true }) || null;
}

/** Hostname of a URL ("" when it can't be parsed). */
export function hostOfUrl(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return cleanHost(new URL(url).hostname);
  } catch {
    return "";
  }
}

/**
 * The blocked-list entry this host falls under, or null. Matches the host's
 * registrable domain, and (for lists saved before private suffixes were
 * understood) any entry the host is under, so an old "myshopify.com" entry
 * still blocks every shop. Blocking errs on the side of matching.
 */
export function blockedEntryFor(host: string, rules: Pick<Rules, "blocked_stores">): string | null {
  const h = cleanHost(host);
  if (!h) return null;
  for (const d of rules.blocked_stores ?? []) {
    if (h === d || h.endsWith(`.${d}`)) return d;
  }
  return null;
}

/**
 * True when this host's store is on the trusted list. Trust matches only a
 * real registrable domain: an old entry that is a bare shared suffix
 * ("myshopify.com") trusts nothing.
 */
export function isTrustedHost(host: string, rules: Pick<Rules, "trusted_stores">): boolean {
  const store = registrableDomain(host);
  return !!store && (rules.trusted_stores ?? []).includes(store);
}

/** The store (registrable domain) of a page URL, or null. */
export function storeOfUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return registrableDomain(new URL(url).hostname);
  } catch {
    return null;
  }
}

/**
 * What the user typed into "add a store" → a registrable domain. Accepts
 * "adt.com", "www.adt.com", "https://shop.adt.com/plans"; non-ASCII names
 * become punycode. Throws a plain-language bad_input otherwise.
 */
export function normaliseStore(input: string): string {
  const raw = input.trim().toLowerCase();
  if (!raw || raw.length > 2048) throw new GuardrailError("bad_input", "Enter a store's web address, like example.com.");
  let host = "";
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
    host = u.hostname;
  } catch {
    throw new GuardrailError("bad_input", `"${input.trim().slice(0, 80)}" isn't a web address. Enter one like example.com.`);
  }
  const domain = registrableDomain(host);
  if (!domain) {
    throw new GuardrailError("bad_input", `"${host.slice(0, 80)}" isn't a store's domain. Enter one like example.com.`);
  }
  return domain;
}

export type StoreList = "blocked_stores" | "trusted_stores";

/**
 * The new value of a store list from an agent's update_rule call: domains
 * given for blocked_stores are added to the saved list; trusted_stores
 * becomes the given domains (the ones left out are removed). Normalised,
 * without repeats, sorted.
 */
export function mergeStoreListValue(name: StoreList, current: string[] | undefined, given: string[]): string[] {
  const next = given.map(normaliseStore);
  const all = name === "blocked_stores" ? [...(current ?? []), ...next] : next;
  return [...new Set(all)].sort();
}

/** Rules with `domain` added to or removed from a store list (a store is never on both lists). */
export function withStore(rules: Rules, list: StoreList, domain: string, add: boolean): Rules {
  const other: StoreList = list === "blocked_stores" ? "trusted_stores" : "blocked_stores";
  const current = rules[list] ?? [];
  if (!add) return { ...rules, [list]: current.filter((d) => d !== domain) };
  if (current.includes(domain)) return rules;
  if (current.length >= MAX_STORES) {
    throw new GuardrailError("bad_input", `You can list up to ${MAX_STORES} stores. Remove one first.`);
  }
  return {
    ...rules,
    [list]: [...current, domain].sort(),
    [other]: (rules[other] ?? []).filter((d) => d !== domain),
  };
}

/* ---------- Confirmed purchases ---------- */

/** The amount a confirmed purchase counts as: charged today, else the recurring charge. */
export function purchaseAmount(e: Pick<LogEntry, "price_today" | "recurring_price">): number | null {
  return e.price_today ?? e.recurring_price ?? null;
}

/** True when both times fall in the same calendar month in this computer's local time zone. */
export function sameLocalMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export type MonthTotal = {
  /** Sum of this month's confirmed purchases priced in US dollars. */
  usd: number;
  /** Confirmed purchases this month (all currencies, priced or not). */
  count: number;
  /** Confirmed purchases in other currencies or without a price: listed, never added. */
  not_added: { id: string; site: string | null; amount: number | null; currency: string }[];
};

/** Checks the user confirmed buying, newest confirmation first. */
export function confirmedPurchases(log: LogEntry[]): LogEntry[] {
  return log
    .filter((e) => e.kind === "check" && e.purchased_at)
    .sort((a, b) => Date.parse(b.purchased_at!) - Date.parse(a.purchased_at!));
}

/** This local calendar month's confirmed purchases. USD only is added up. */
export function confirmedThisMonth(log: LogEntry[], now = new Date()): MonthTotal {
  const out: MonthTotal = { usd: 0, count: 0, not_added: [] };
  for (const e of confirmedPurchases(log)) {
    if (!sameLocalMonth(new Date(e.purchased_at!), now)) continue;
    out.count++;
    const amount = purchaseAmount(e);
    const currency = e.currency ?? "USD";
    if (amount !== null && currency === "USD") out.usd += amount;
    else out.not_added.push({ id: e.id, site: e.site, amount, currency });
  }
  out.usd = Math.round(out.usd * 100) / 100;
  return out;
}

/* ---------- After the verdict ---------- */

const RANK: Record<Decision, number> = { ALLOW: 0, ASK: 1, BLOCK: 2 };
const fromReasons = (reasons: Reason[]): Decision =>
  reasons.some((r) => r.severity === "block") ? "BLOCK" : reasons.some((r) => r.severity === "ask") ? "ASK" : "ALLOW";

const limitLabel = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const DAY_MS = 86_400_000;

/**
 * The spending controls applied to a computed verdict. Pure: the caller passes
 * the rules, the activity log and the clock. Only adds reasons, except for a
 * trusted store, whose "ask before subscribing" becomes a note.
 */
export function applyControlsTo(
  input: { decision: Decision; reasons: Reason[]; costs: CostSummary; url?: string | null },
  rules: Rules,
  log: LogEntry[],
  now = new Date()
): { decision: Decision; reasons: Reason[] } {
  let reasons = [...input.reasons];
  let decision = input.decision;
  // input.url is the FINAL page after redirects.
  const store = storeOfUrl(input.url);
  const host = hostOfUrl(input.url);
  const blocked = host ? blockedEntryFor(host, rules) : null;

  if (blocked) {
    reasons.unshift(blockedStoreReason(blocked));
  }

  // Trusted: never skips the terms check, only softens "ask before subscribing".
  if (store && !blocked && isTrustedHost(host, rules)) {
    const before = reasons;
    reasons = reasons.map((r) =>
      r.rule === "allow_subscriptions" && r.severity === "ask"
        ? {
            ...r,
            severity: "info" as const,
            message: `${r.message.replace(/ — your rules say to ask before subscribing\.$/, ".")} You trust ${store}, so this is a note, not a question.`,
          }
        : r
    );
    if (reasons.some((r, i) => r !== before[i])) decision = fromReasons(reasons);
  }

  const { currency } = input.costs;
  const amount = input.costs.due_today ?? input.costs.recurring;

  // Monthly total of confirmed purchases (USD only).
  const cap = rules.monthly_total_usd;
  if (cap && currency === "USD" && amount !== null && amount > 0) {
    const confirmed = confirmedThisMonth(log, now).usd;
    const total = Math.round((confirmed + amount) * 100) / 100;
    if (total > cap) {
      reasons.push({
        rule: "monthly_total_usd",
        severity: "block",
        message: `You've confirmed ${formatAmount(confirmed)} this month; this would make it ${formatAmount(total)}, over your ${limitLabel(cap)} total.`,
        evidence: null,
      });
    }
  }

  // Bought before? Same store confirmed in the last 30 days, or a higher price than last time.
  if (store) {
    const last = confirmedPurchases(log).find((e) => storeOfUrl(e.url) === store || e.site === store);
    if (last?.purchased_at) {
      const lastAmount = purchaseAmount(last);
      const lastCurrency = last.currency ?? "USD";
      const paid = lastAmount !== null ? ` for ${formatAmount(lastAmount, lastCurrency)}` : "";
      const recent = now.getTime() - Date.parse(last.purchased_at) <= 30 * DAY_MS;
      const higher = amount !== null && lastAmount !== null && lastCurrency === currency && amount > lastAmount + 0.005;
      if (recent || higher) {
        const parts = [`You confirmed buying from ${store} on ${dateLabel(last.purchased_at)}${paid}.`];
        if (higher) parts.push(`This costs ${formatAmount(amount!, currency)}, more than last time.`);
        parts.push(recent && !higher ? "Make sure this isn't a repeat purchase." : "Check you mean to buy again at this price.");
        reasons.push({ rule: "bought_before", severity: "ask", message: parts.join(" "), evidence: null });
      }
    }
  }

  const added = fromReasons(reasons);
  if (RANK[added] > RANK[decision]) decision = added;
  return { decision, reasons };
}

/** The hook runCheck calls right after its verdict: loads rules and log, never fails the check. */
export async function applyControls(input: {
  decision: Decision;
  reasons: Reason[];
  costs: CostSummary;
  url?: string | null;
}): Promise<{ decision: Decision; reasons: Reason[] }> {
  const [rules, log] = await Promise.all([loadRules(), readLog()]);
  return applyControlsTo(input, rules, log);
}

/* ---------- Before the model ---------- */

export const PAUSED_MESSAGE =
  "You've paused agent purchases. Only you can turn agent buying back on, on Guardrail's Rules page.";

function blockedStoreReason(store: string): Reason {
  return {
    rule: "blocked_stores",
    severity: "block",
    message: `You've blocked ${store}. Remove it from your blocked stores on the Rules page if you want to buy here.`,
    evidence: null,
  };
}

const none = { value: null, quote: null };
const EMPTY_EXTRACTION: Extraction = {
  currency: null,
  price_today: none,
  recurring_price: none,
  billing_period: none,
  trial_converts_on_or_after: none,
  trial_days: none,
  commitment_months: none,
  early_termination_fee: none,
  cancel_method: none,
  auto_renew: none,
  pre_ticked_addons: [],
  added_fees: [],
  other_catches: [],
};

/** Shown as the model of a check that was stopped before any model call. */
export const NO_MODEL = "none (stopped by your rules before reading the page)";

/** Why this check must stop before reading the page, or null. Pure. */
export function precheckReason(
  req: Pick<CheckRequest, "url">,
  source: CheckSource,
  rules: Rules,
  agent = false
): Reason | null {
  if ((agent || source === "mcp") && rules.agent_purchases_paused) {
    return { rule: "agent_purchases_paused", severity: "block", message: PAUSED_MESSAGE, evidence: null };
  }
  return blockedHopReason(req.url ? [req.url] : [], rules);
}

/** BLOCK reason when any page visited (the link and every redirect hop) is a blocked store. */
export function blockedHopReason(urls: string[], rules: Rules): Reason | null {
  for (const u of urls) {
    const entry = blockedEntryFor(hostOfUrl(u), rules);
    if (entry) return blockedStoreReason(entry);
  }
  return null;
}

/**
 * Paused agents and blocked stores: BLOCK without fetching the page or calling
 * the model. Logged like any check. Returns null when the check should run.
 */
export async function precheck(
  req: CheckRequest,
  opts: { source?: CheckSource; log?: boolean; agent?: boolean } = {}
): Promise<CheckResult | null> {
  const start = Date.now();
  const source = opts.source ?? req.source ?? "web";
  let reason: Reason | null;
  try {
    reason = precheckReason(req, source, await loadRules(), opts.agent);
  } catch (err) {
    // Rules we can't read are never replaced by guesses: stop the check.
    if (!isRulesUnreadable(err)) throw err;
    reason = { rule: "rules_unreadable", severity: "block", message: RULES_UNREADABLE_MESSAGE, evidence: null };
  }
  if (!reason) return null;
  return stoppedResult(req, reason, source, start, opts.log);
}

/** A BLOCK made without reading the page (no model call), logged like any check. */
export async function stoppedResult(
  req: Pick<CheckRequest, "url" | "intent">,
  reason: Reason,
  source: CheckSource,
  start: number,
  log?: boolean
): Promise<CheckResult> {
  const opts = { log };
  let site: string | undefined;
  let url: string | undefined;
  if (req.url) {
    try {
      const u = new URL(req.url);
      site = u.hostname.replace(/^www\./, "");
      u.search = "";
      u.hash = "";
      url = u.toString();
    } catch {
      /* no site */
    }
  }
  const latency_ms = Date.now() - start;
  let id = "";
  if (opts.log !== false) {
    try {
      const entry = await appendLog({
        kind: "check",
        source,
        decision: "BLOCK",
        site: site ?? null,
        url: url ?? null,
        intent: req.intent ?? null,
        price_today: null,
        recurring_price: null,
        billing_period: null,
        currency: null,
        top_reason: reason.message,
        latency_ms,
        model: NO_MODEL,
        override_of: null,
        cost: zeroCost(),
      });
      id = entry.id;
    } catch {
      /* logging never fails a check */
    }
  }
  return {
    id,
    decision: "BLOCK",
    reasons: [reason],
    extraction: EMPTY_EXTRACTION,
    costs: {
      currency: "USD",
      due_today: null,
      recurring: null,
      billing_period: null,
      first_year_total: null,
      first_year_breakdown: null,
    },
    latency_ms,
    llm_latency_ms: 0,
    model: NO_MODEL,
    cost: zeroCost(),
    url,
    site,
    intent: req.intent,
    trial_days: null,
    text_trimmed: false,
  };
}
