import type { Extraction } from "./types";

/**
 * Normalise text for quote matching: case, whitespace, curly quotes, dashes
 * and non-breaking spaces vary between how a page renders and how the model
 * copies it, but the words and numbers must be the page's own.
 */
export function normaliseForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True if every part of the quote appears in the page. The model may elide
 * the middle of a long sentence with "..." / "…", so each piece is checked on
 * its own; surrounding quote marks and trailing punctuation are ignored.
 */
export function quoteAppearsIn(quote: string, normalisedPage: string): boolean {
  const pieces = normaliseForMatch(quote)
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((p) => p.replace(/^["'\s]+|["'\s.,;:]+$/g, ""))
    .filter((p) => p.length > 0);
  if (pieces.length === 0) return false;
  return pieces.every((p) => normalisedPage.includes(p));
}

/**
 * Template placeholders a page forgot to fill in ("{ar}/year", "{{price}}",
 * "${amount}", "[[cost]]", "%PRICE%"). A quote containing one proves nothing
 * and must never be shown as evidence.
 */
const PLACEHOLDER = /\{\{?\s*[\w.$-]*\s*\}\}?|\$\{[^}]*\}|\[\[[^\]]*\]\]|%[A-Za-z_]+%/;

export function hasPlaceholder(quote: string): boolean {
  return PLACEHOLDER.test(quote);
}

const FIELDS = [
  "price_today",
  "recurring_price",
  "billing_period",
  "trial_converts_on_or_after",
  "trial_days",
  "commitment_months",
  "early_termination_fee",
  "cancel_method",
  "auto_renew",
] as const;
/** Evidenced fields added later; optional so older saved results still parse. */
export const OPTIONAL_FIELDS = [
  "billed_upfront_total",
  "upfront_months",
  "usage_based",
  "trial_requires_card",
  "refund_window",
] as const;
type Field = (typeof FIELDS)[number] | (typeof OPTIONAL_FIELDS)[number];

export type EvidenceCheck = {
  /** Quotes the model returned that are not on the page. */
  unverified: Set<string>;
  /** Scalar fields whose value was found but whose quote isn't on the page. */
  unverifiedFields: Set<Field>;
};

/**
 * Check every quote in an extraction against the page text. Nothing is
 * removed here; callers decide what to do with unverified evidence.
 */
export function verifyEvidence(ex: Extraction, pageText: string): EvidenceCheck {
  const page = normaliseForMatch(pageText);
  const unverified = new Set<string>();
  const unverifiedFields = new Set<Field>();
  const check = (quote: string | null): boolean => {
    if (!quote) return true;
    if (!hasPlaceholder(quote) && quoteAppearsIn(quote, page)) return true;
    unverified.add(quote);
    return false;
  };
  for (const f of FIELDS) {
    const field = ex[f];
    if (field.value !== null && field.quote && !check(field.quote)) unverifiedFields.add(f);
  }
  for (const f of OPTIONAL_FIELDS) {
    const field = ex[f];
    if (field && field.value !== null && (!field.quote || !check(field.quote))) unverifiedFields.add(f);
  }
  const upfront = ex.billed_upfront_total;
  if (upfront && upfront.value !== null && (!upfront.quote || !quoteShowsAmount(upfront.value, upfront.quote))) {
    unverifiedFields.add("billed_upfront_total");
  }
  // A price must be backed by a quote that shows that very amount: a missing
  // quote, or a quote like "Add to cart" for a $9 price, proves nothing.
  for (const f of ["price_today", "recurring_price"] as const) {
    const { value, quote } = ex[f];
    if (value !== null && (!quote || !quoteShowsAmount(value, quote))) unverifiedFields.add(f);
  }
  for (const list of [ex.pre_ticked_addons, ex.added_fees, ex.other_catches, ex.plans ?? []]) {
    for (const item of list) check(item.quote);
  }
  return { unverified, unverifiedFields };
}

/** "499" → matches "499", "499.00", "499.0"; "19.99" → "19.99". Thousands separators allowed. */
function numberPattern(n: number): string {
  const [int, dec] = n.toFixed(2).split(".");
  const intPat = Number(int).toLocaleString("en-US").replace(/,/g, ",?");
  return dec === "00" ? `${intPat}(?:\\.0{1,2})?` : `${intPat}\\.${dec.replace(/0$/, "")}0?`;
}

/**
 * True if the quote contains this amount ("$1,188" for 1188, "149 €" for 149).
 * A zero price is also shown by "free".
 */
export function quoteShowsAmount(value: number, quote: string): boolean {
  if (value === 0 && /\bfree\b/i.test(quote)) return true;
  return new RegExp(`(?<![\\d,.])${numberPattern(value)}(?!\\d|\\.\\d)`, "i").test(quote);
}

/** True if the quote shows this exact amount as a per-month price ("$499/month", "$499 per month"). */
export function isQuotedPerMonth(value: number, quote: string): boolean {
  const re = new RegExp(
    `(?<![\\d,.])${numberPattern(value)}(?![\\d.])\\s*(?:usd\\s*)?(?:/\\s*mo\\b|/\\s*month|per\\s+month|a\\s+month|each\\s+month|monthly|mo\\b)`,
    "i"
  );
  return re.test(quote);
}

/** "billed monthly", "monthly payments": a per-month price on an annual contract is paid month by month. */
const PAID_MONTHLY = /billed\s+monthly|monthly\s+(?:payments?|billing|installments?)|paid\s+monthly|pay\s+monthly/i;

/**
 * Guard against a common misreading: "$X/month, billed annually" extracted as
 * recurring_price X with billing_period "annual", which under-counts the
 * yearly cost twelvefold. If the quoted price is per month:
 * - "annual, billed monthly": a monthly price with a 12-month commitment;
 * - otherwise the year is paid up front: keep the per-month figure as a
 *   monthly price and mark a 12-month up-front term, so the real yearly
 *   charge is used when the page shows it and flagged as unknown when not.
 */
export function fixPerMonthBilledAnnually(ex: Extraction): Extraction {
  const quote = ex.recurring_price.quote ?? "";
  if (
    ex.billing_period.value !== "annual" ||
    ex.recurring_price.value === null ||
    !isQuotedPerMonth(ex.recurring_price.value, quote)
  ) {
    return ex;
  }
  const billingQuote = ex.billing_period.quote ?? quote;
  if (PAID_MONTHLY.test(`${quote} ${billingQuote}`)) {
    return {
      ...ex,
      billing_period: { value: "monthly", quote: billingQuote },
      commitment_months:
        ex.commitment_months.value !== null && ex.commitment_months.value >= 12
          ? ex.commitment_months
          : { value: 12, quote: billingQuote },
    };
  }
  return {
    ...ex,
    billing_period: { value: "monthly", quote: billingQuote },
    upfront_months:
      ex.upfront_months?.value != null ? ex.upfront_months : { value: 12, quote: billingQuote },
  };
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, b * 0.005);

/** Term lengths a per-month price is commonly divided over. */
const TERM_MONTHS = [12, 15, 24, 36];

/**
 * A per-month figure for a term billed up front, made into the real charge:
 * - the page shows the up-front amount (billed_upfront_total), or
 * - price_today is the per-month price times a term length
 *   ("$228 today", "$19/mo"), which is a prepaid term, not 12 more payments.
 * When the up-front amount is unknown the extraction is left alone and the
 * cost summary says the charge isn't shown.
 */
export function fixPrepaidTerm(ex: Extraction): Extraction {
  const per = ex.recurring_price.value;
  const today = ex.price_today.value;
  if (ex.billing_period.value !== "monthly" || per === null || per <= 0) return ex;
  const months = ex.upfront_months?.value ?? null;
  const total = ex.billed_upfront_total;
  const asTerm = (charge: number, quote: string | null, termMonths: number): Extraction => ({
    ...ex,
    price_today:
      today === null || near(today, per) || near(today, charge)
        ? { value: charge, quote: near(today ?? -1, charge) ? ex.price_today.quote : quote }
        : ex.price_today,
    recurring_price: { value: charge, quote },
    billing_period: {
      value: termMonths === 12 ? "annual" : termMonths === 6 ? "semiannual" : termMonths === 3 ? "quarterly" : "other",
      quote: ex.billing_period.quote,
    },
    upfront_months: { value: termMonths, quote: ex.upfront_months?.quote ?? quote },
  });
  if (months !== null && months > 1 && total && total.value !== null && total.value > per) {
    return asTerm(total.value, total.quote, months);
  }
  if (today !== null && today > per) {
    const k = TERM_MONTHS.find((m) => near(today, per * m));
    if (k) return asTerm(today, ex.price_today.quote, k);
  }
  return ex;
}

/** "Top up $10", "one-off credit pack": a single purchase, not a subscription. */
const TOP_UP = /\btop[- ]?ups?\b|\bone[- ]off\b|\bcredit\s+packs?\b/i;
const AUTO_RECHARGE = /auto[- ]?(?:recharge|reload|top[- ]?up|refill)/i;

/**
 * Make the extraction internally consistent before the rules run:
 * a one-time purchase has no recurring price (the model sometimes copies the
 * one-off price into both fields, which would read as a subscription), a
 * one-off top-up is a one-time purchase, a percentage fee is never a dollar
 * amount, metered prices are not due today, and per-month prices for terms
 * billed up front are turned into the real charge.
 */
export function normaliseExtraction(ex: Extraction): Extraction {
  let out = ex;
  const priceQuotes = `${ex.recurring_price.quote ?? ""} ${ex.billing_period.quote ?? ""} ${ex.price_today.quote ?? ""}`;
  if (
    out.billing_period.value !== "one_time" &&
    out.billing_period.value !== null &&
    TOP_UP.test(priceQuotes) &&
    !AUTO_RECHARGE.test(priceQuotes)
  ) {
    out = { ...out, billing_period: { value: "one_time", quote: out.billing_period.quote } };
  }
  if (out.billing_period.value === "one_time" && out.recurring_price.value !== null) {
    out = {
      ...out,
      price_today: out.price_today.value === null ? out.recurring_price : out.price_today,
      recurring_price: { value: null, quote: null },
    };
  }
  out = { ...out, added_fees: out.added_fees.map(percentFee) };
  if (out.usage_based?.value === true) {
    out = {
      ...out,
      price_today: { value: null, quote: null },
      recurring_price: { value: null, quote: null },
      billing_period: { value: null, quote: null },
    };
  }
  return fixPrepaidTerm(fixPerMonthBilledAnnually(out));
}

/** "2% online store transaction fee" read as $2 becomes a 2% fee with no dollar amount. */
export function percentFee<F extends Extraction["added_fees"][number]>(fee: F): F {
  const n = fee.amount ?? fee.percent ?? null;
  if (n === null) return fee;
  const pct = new RegExp(`(?<![\\d.])${numberPattern(n)}\\s*%`).test(fee.quote);
  const dollars = new RegExp(`[$€£]\\s*${numberPattern(n)}(?![\\d])`).test(fee.quote);
  if (fee.percent != null || (pct && !dollars)) return { ...fee, amount: null, percent: n };
  return fee;
}
