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
type Field = (typeof FIELDS)[number];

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
    if (quoteAppearsIn(quote, page)) return true;
    unverified.add(quote);
    return false;
  };
  for (const f of FIELDS) {
    const field = ex[f];
    if (field.value !== null && field.quote && !check(field.quote)) unverifiedFields.add(f);
  }
  // A price must be backed by a quote that shows that very amount: a missing
  // quote, or a quote like "Add to cart" for a $9 price, proves nothing.
  for (const f of ["price_today", "recurring_price"] as const) {
    const { value, quote } = ex[f];
    if (value !== null && (!quote || !quoteShowsAmount(value, quote))) unverifiedFields.add(f);
  }
  for (const list of [ex.pre_ticked_addons, ex.added_fees, ex.other_catches]) {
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

/**
 * Guard against a common misreading: "$X/month, billed annually" extracted as
 * recurring_price X with billing_period "annual", which under-counts the
 * yearly cost twelvefold. If the quoted price is per month, treat it as a
 * monthly price with a 12-month commitment.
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
  return {
    ...ex,
    billing_period: { value: "monthly", quote: ex.billing_period.quote ?? quote },
    commitment_months:
      ex.commitment_months.value !== null && ex.commitment_months.value >= 12
        ? ex.commitment_months
        : { value: 12, quote: ex.billing_period.quote ?? quote },
  };
}

/**
 * Make the extraction internally consistent before the rules run:
 * a one-time purchase has no recurring price (the model sometimes copies the
 * one-off price into both fields, which would read as a subscription), and a
 * per-month price billed annually is counted as monthly.
 */
export function normaliseExtraction(ex: Extraction): Extraction {
  const fixed =
    ex.billing_period.value === "one_time" && ex.recurring_price.value !== null
      ? { ...ex, recurring_price: { value: null, quote: null } }
      : ex;
  return fixPerMonthBilledAnnually(fixed);
}
