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

/** "per user", "/seat", "a member" between a price and its period ("$10 per user/month"). */
const PER_SEAT = `(?:(?:/\\s*|per\\s+|a\\s+|each\\s+)(?:users?|seats?|members?|editors?|persons?|people|heads?|agents?)\\b\\s*,?\\s*)?`;

/** True if the quote shows this exact amount as a per-month price ("$499/month", "$499 per month", "$10 per user/month"). */
export function isQuotedPerMonth(value: number, quote: string): boolean {
  const re = new RegExp(
    `(?<![\\d,.])${numberPattern(value)}(?![\\d.])\\s*(?:usd\\s*)?${PER_SEAT}(?:/\\s*mo\\b|/\\s*month|per\\s+month|a\\s+month|each\\s+month|monthly|mo\\b)`,
    "i"
  );
  return re.test(quote);
}

/** True if the price is per user/seat ("$10 per user/month"). */
export function isPerSeat(quote: string | null | undefined): boolean {
  return !!quote && /(?:\/\s*|\bper\s+|\ba\s+|\beach\s+)(?:users?|seats?|members?|editors?)\b/i.test(quote);
}

/**
 * The page text from where the quote starts to a little after it ends, so a
 * price quoted alone ("$10") is read with the words that follow it on the
 * page ("per user/month"). Null when the quote isn't found on the page.
 */
function quoteWithFollowing(quote: string, pageText: string, extra = 40): string | null {
  const page = normaliseForMatch(pageText);
  const q = normaliseForMatch(quote).replace(/^["'\s]+|["'\s.,;:]+$/g, "");
  if (!q || q.includes("...") || q.includes("…")) return null;
  const at = page.indexOf(q);
  return at < 0 ? null : page.slice(at, at + q.length + extra);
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
export function fixPerMonthBilledAnnually(ex: Extraction, pageText?: string): Extraction {
  const quote = ex.recurring_price.quote ?? "";
  const per = ex.recurring_price.value;
  if (ex.billing_period.value !== "annual" || per === null || per <= 0) return ex;
  // The price's own quote, or the words right after it on the page.
  const following = pageText && quote ? quoteWithFollowing(quote, pageText) : null;
  const perMonthIn = [quote, following].find((t): t is string => !!t && isQuotedPerMonth(per, t));
  if (!perMonthIn) return ex;
  const billingQuote = ex.billing_period.quote ?? quote;
  // The page prints the yearly total next to the monthly figure
  // ("$120/year ($10/month)"): that is the up-front charge.
  if (!ex.billed_upfront_total || ex.billed_upfront_total.value === null) {
    const yearly = Math.round(per * 12 * 100) / 100;
    const shown = [quote, following, ex.billing_period.quote, ex.price_today.quote].find(
      (t): t is string => !!t && quoteShowsAmount(yearly, t)
    );
    if (shown) ex = { ...ex, billed_upfront_total: { value: yearly, quote: shown } };
  }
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
  // A required equipment/installation purchase is not a prepaid term, even
  // when it happens to be close to 12 months of the plan ($599 vs 12 × $49.99).
  if (today !== null && isRequiredPurchaseQuote(ex.price_today.quote)) return ex;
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
/** A price per period, or a renewal: "$19.99/month", "per year", "renews automatically". */
const PER_PERIOD =
  /\/\s*(?:mo|month|yr|year|wk|week|day)\b|\bper\s+(?:mo|month|year|yr|week|day)\b|\ba\s+(?:month|year|week)\b|\b(?:monthly|annually|yearly|weekly)\b|\brenew|\brecurr|\bsubscri|\bevery\s+(?:\d+\s+)?(?:months?|years?|weeks?|days?)\b/i;
/** Metered billing ("per-second billing", "$0.06/hour", "pay as you go"). */
const METERED =
  /per[- ](?:second|minute|hour)\b|\bhourly\b|\/\s*(?:hr|hour|sec|second|min|minute)\b|pay[- ]as[- ]you[- ]go|\bmetered\b|usage[- ]based|per\s+(?:1k|1m|million|thousand)\s+tokens|per\s+gb\b/i;
/** An amount with its own period right after it: "$120/month", "$2,400 per year". */
const AMOUNT_PER_PERIOD =
  /[$€£]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:usd\s*)?(?:\/\s*|per\s+|a\s+|each\s+)(?:mo|month|yr|year|wk|week|quarter)\b/i;

/** A quote showing a fixed price per period, with nothing metered or sub-cent in it. */
function isFixedRecurringQuote(q: string | null | undefined): boolean {
  return !!q && AMOUNT_PER_PERIOD.test(q) && !METERED.test(q) && !SUB_CENT.test(q);
}

/** A sub-cent unit price, as metered pricing shows ("$0.00595"). */
const SUB_CENT = /[$€£]\s*0\.\d{3,}/;
/** "then renews to monthly plan at $12.99/month", "then $2,400 per year". */
const RENEWAL =
  /\b(?:renews?|renewing|renewal|then|thereafter|after\s+that)\b[^$€£.]{0,60}?[$€£]\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:usd\s*)?(?:\/\s*|per\s+|a\s+|each\s+|every\s+)?(mo|month|monthly|yr|year|yearly|annually|annual|week|weekly|quarter|quarterly)?\b/i;

const RENEWAL_PERIOD: Record<string, Extraction["billing_period"]["value"]> = {
  mo: "monthly", month: "monthly", monthly: "monthly",
  yr: "annual", year: "annual", yearly: "annual", annually: "annual", annual: "annual",
  week: "weekly", weekly: "weekly", quarter: "quarterly", quarterly: "quarterly",
};

/** Common plan tier words; together with the page's own plan names they identify a plan in a quote. */
const TIER_WORDS = [
  "basic", "standard", "premium", "plus", "pro", "ultimate", "deluxe", "essential", "essentials", "starter",
  "family", "individual", "duo", "student", "business", "enterprise", "team", "personal", "advanced", "select",
];

/** Plan names a quote mentions: the page's plan names, else tier words. Normalised, longest names win. */
function planNamesIn(quote: string | null | undefined, ex: Extraction): string[] {
  if (!quote) return [];
  let text = ` ${normaliseForMatch(quote)} `;
  const names = [
    ...(ex.plans ?? []).map((p) => normaliseForMatch(p.name)).filter((n) => n.length >= 3),
    ...TIER_WORDS,
  ].sort((a, b) => b.length - a.length);
  const found: string[] = [];
  for (const n of names) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, "g");
    if (re.test(text)) {
      found.push(n);
      text = text.replace(re, " ");
    }
  }
  return found;
}

/** Sentences of the page (raw text) that show this amount. */
function sentencesShowing(pageText: string, amount: number | null): string[] {
  if (amount === null) return [];
  return pageText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter((t) => t && quoteShowsAmount(amount, t));
}

/** A price or discount that lasts N months: "save 15% on their first 12 months", "$5/mo for the first 6 months". */
const DISCOUNT_PERIOD =
  /\b(?:save|saving|savings|off|discount(?:ed)?|promo(?:tional)?|intro(?:ductory)?|special\s+(?:price|offer|rate)|first\s+\d+\s*(?:months?|mos?\.?))\b/i;
/** Wording that makes a term binding: a discount next to it is still a commitment. */
const OBLIGATION =
  /\b(?:commit(?:ment|ted|s)?|contracts?|agreements?|minimum|required|requires?|must|lock(?:ed|s|-in)?|terminat(?:e|ion)|cancell?ation\s+(?:fee|charge|penalty)|early\s+cancell?ation|binding|obligat\w*|term\s+(?:of|plan))\b|\b\d+\s*-?\s*(?:mo\.?|mos\.?|months?)\s+(?:[a-z]+\s+){0,3}plans?\b/i;

/** The sentence of the page holding the quote, with a little text on either side. */
function quoteContext(quote: string, pageText: string, extra = 80): string | null {
  const page = normaliseForMatch(pageText);
  const q = normaliseForMatch(quote).replace(/^["'\s]+|["'\s.,;:]+$/g, "");
  if (!q || q.includes("...") || q.includes("…")) return null;
  const at = page.indexOf(q);
  return at < 0 ? null : page.slice(Math.max(0, at - extra), at + q.length + extra);
}

/**
 * A discount or price period is not a commitment: "save 15% on their first
 * 12 months" read as a 12-month commitment is cleared, with a note. Any
 * obligation wording in the quote, right beside it on the page, or in any
 * page sentence naming the same number of months keeps the commitment, so a
 * page can't hide a real lock-in behind discount words.
 */
export function fixDiscountPeriodCommitment(ex: Extraction, pageText?: string): Extraction {
  const c = ex.commitment_months;
  const quote = c.quote;
  if (c.value === null || !quote || !DISCOUNT_PERIOD.test(quote) || OBLIGATION.test(quote)) return ex;
  if (ex.early_termination_fee.value !== null) return ex;
  if (pageText !== undefined) {
    const ctx = quoteContext(quote, pageText);
    if (ctx === null || hasPlaceholder(quote) || OBLIGATION.test(ctx)) return ex;
    const n = new RegExp(`(?<![\\d.])${c.value}\\s*-?\\s*(?:mo\\b|mos\\b|months?\\b|month-)`, "i");
    const sameTerm = pageText
      .split(/(?<=[.!?])\s+|\n+/)
      .some((t) => n.test(t) && OBLIGATION.test(t));
    if (sameTerm) return ex;
  }
  return {
    ...ex,
    commitment_months: { value: null, quote: null },
    other_catches: [
      ...ex.other_catches,
      { name: `A discount or price for ${c.value} months, not a commitment: ${quote}`, quote },
    ],
  };
}

/**
 * Make the extraction internally consistent before the rules run:
 * a one-time purchase has no recurring price (the model sometimes copies the
 * one-off price into both fields, which would read as a subscription), a
 * one-off top-up is a one-time purchase, a percentage fee is never a dollar
 * amount, metered prices are not due today, and per-month prices for terms
 * billed up front are turned into the real charge.
 *
 * With the page text, a value that would soften the verdict (usage_based,
 * "no card required", an up-front term, a top-up) counts only when its quote
 * is verified on the page: the page is hostile, and doubt must not ALLOW.
 */
export function normaliseExtraction(ex: Extraction, pageText?: string): Extraction {
  const page = pageText === undefined ? null : normaliseForMatch(pageText);
  const onPage = (q: string | null | undefined): boolean =>
    page === null ? true : !!q && !hasPlaceholder(q) && quoteAppearsIn(q, page);
  let out = ex;

  // Softening values need a verified quote.
  if (page !== null) {
    if (out.usage_based?.value === true && !onPage(out.usage_based.quote)) out = { ...out, usage_based: undefined };
    if (out.trial_requires_card?.value === false && !onPage(out.trial_requires_card.quote)) {
      out = { ...out, trial_requires_card: undefined };
    }
    if (out.upfront_months && out.upfront_months.value !== null && !onPage(out.upfront_months.quote)) {
      out = { ...out, upfront_months: undefined };
    }
    if (out.billed_upfront_total && out.billed_upfront_total.value !== null && !onPage(out.billed_upfront_total.quote)) {
      out = { ...out, billed_upfront_total: undefined };
    }
  }

  const price = out.price_today.value ?? out.recurring_price.value;
  const priceQuotes = [out.recurring_price.quote, out.billing_period.quote, out.price_today.quote].filter(
    (q): q is string => !!q
  );
  const sentences = pageText ? sentencesShowing(pageText, price) : [];

  // A fixed price per period ("$120/month") is never cleared as usage-based,
  // whatever else the page or the model says ("extra data $15 per GB").
  const fixedRecurring = isFixedRecurringQuote(out.recurring_price.quote) || isFixedRecurringQuote(out.price_today.quote);
  if (fixedRecurring && out.usage_based?.value === true) out = { ...out, usage_based: undefined };

  // Metered: a per-second/hour price is not "due today" (only from page text).
  // Only the price's own quote may make it usage-based; a sub-cent unit price
  // in that quote ("$0.00595 $4.00") may lean on the page's billing sentence.
  if (pageText && !fixedRecurring && out.usage_based?.value !== true && price !== null) {
    const meteredHere = priceQuotes.filter(onPage).find((t) => METERED.test(t));
    const subCent = priceQuotes.some((q) => onPage(q) && SUB_CENT.test(q));
    const meteredPage = subCent
      ? pageText.split(/(?<=[.!?])\s+|\n+/).map((t) => t.trim()).find((t) => METERED.test(t))
      : undefined;
    const quote = meteredHere ?? meteredPage;
    if (quote) out = { ...out, usage_based: { value: true, quote: quote.slice(0, 300) } };
  }

  // A renewal price counts only from a verified quote that shows that very
  // amount and names the same plan as the price (an add-on's or another
  // plan's renewal must not stand in for this one).
  const pricePlan = planNamesIn(out.price_today.quote ?? out.recurring_price.quote, out);
  const samePlan = (q: string) => {
    const names = planNamesIn(q, out);
    const same = (a: string, b: string) => a.includes(b) || b.includes(a);
    if (pricePlan.length === 0) return true;
    return names.length > 0 && names.every((n) => pricePlan.some((p) => same(n, p)));
  };
  // A trial counts only for the plan being priced: a trial whose quote or
  // wording names another plan ("Enterprise: start free for 30 days" next to
  // Team at $4/user/month) doesn't delay this plan's charges. When the plans
  // can't be told apart, the trial is kept as before.
  const trialText = [out.trial_days.quote, out.trial_converts_on_or_after.quote, out.trial_converts_on_or_after.value]
    .filter((t): t is string => !!t)
    .join(" ");
  if (trialText && (out.trial_days.value !== null || out.trial_converts_on_or_after.value !== null)) {
    const priced = out.recurring_price.value ?? out.price_today.value;
    const byPrice =
      priced === null ? [] : (out.plans ?? []).filter((p) => p.price !== null && Math.abs(p.price - priced) < 0.005);
    // With a plans list, only its names count ("Advanced Security" is not a plan).
    const listed = (out.plans ?? []).map((p) => normaliseForMatch(p.name)).filter((n) => n.length >= 3);
    const namesIn = (t: string | null | undefined) =>
      listed.length >= 2 ? planNamesIn(t, out).filter((n) => listed.includes(n)) : planNamesIn(t, out);
    const pricedPlans = [
      ...namesIn(out.price_today.quote ?? out.recurring_price.quote),
      ...(byPrice.length === 1 ? [normaliseForMatch(byPrice[0].name)] : []),
    ];
    const trialPlans = namesIn(trialText);
    const same = (a: string, b: string) => a.includes(b) || b.includes(a);
    if (
      pricedPlans.length > 0 &&
      trialPlans.length > 0 &&
      !trialPlans.some((t) => pricedPlans.some((p) => same(t, p)))
    ) {
      const days = out.trial_days.value;
      out = {
        ...out,
        trial_days: { value: null, quote: null },
        trial_converts_on_or_after: { value: null, quote: null },
        trial_requires_card: undefined,
        other_catches: [
          ...out.other_catches,
          {
            name: `The page mentions a ${days ? `${days}-day ` : ""}trial for another plan; it doesn't apply to this one.`,
            quote: out.trial_days.quote ?? out.trial_converts_on_or_after.quote ?? "",
          },
        ],
      };
    }
  }

  if (out.renewal_price !== undefined || out.renewal_period !== undefined) {
    const rp = out.renewal_price;
    const per = out.renewal_period;
    const ok =
      !!rp && rp.value !== null && !!rp.quote && rp.value > 0 &&
      onPage(rp.quote) && quoteShowsAmount(rp.value, rp.quote) && samePlan(rp.quote) &&
      !!per && per.value !== null && !!per.quote && onPage(per.quote);
    if (!ok) out = { ...out, renewal_price: undefined, renewal_period: undefined };
  }

  // A stated renewal price after an intro term (from verified text only).
  if (pageText && out.renewal_price === undefined) {
    for (const t of [...priceQuotes.filter(onPage), ...sentences]) {
      const m = t.match(RENEWAL);
      if (!m) continue;
      const value = Number(m[1].replace(/,/g, ""));
      const period = m[2] ? (RENEWAL_PERIOD[m[2].toLowerCase()] ?? null) : null;
      if (!Number.isFinite(value) || value <= 0 || !period || !samePlan(t)) continue;
      out = { ...out, renewal_price: { value, quote: t }, renewal_period: { value: period, quote: t } };
      break;
    }
  }

  // A top-up is one-time only when nothing shows a per-period price or renewal.
  const renews =
    out.auto_renew.value === true ||
    priceQuotes.some((q) => PER_PERIOD.test(q)) ||
    sentences.some((t) => PER_PERIOD.test(t));
  const verifiedQuotes = priceQuotes.filter(onPage).join(" ");
  if (
    out.billing_period.value !== "one_time" &&
    out.billing_period.value !== null &&
    TOP_UP.test(verifiedQuotes) &&
    !AUTO_RECHARGE.test(priceQuotes.join(" ")) &&
    !renews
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
  out = fixExitWording(out, pageText);
  out = fixRequiredPurchase(out);
  return fixPrepaidTerm(fixPerMonthBilledAnnually(fixDiscountPeriodCommitment(out, pageText), pageText));
}

/** A fee for leaving early is said to apply ("Early cancel fees apply"). */
const FEE_APPLIES =
  /\b(?:early[- ](?:cancel(?:l?ation)?|termination|exit)|cancell?ation|termination)\s+(?:fees?|charges?|penalt(?:y|ies))\s+(?:may\s+|will\s+)?apply\b|\b(?:early[- ](?:cancel(?:l?ation)?|termination)|cancell?ation|termination)\s+fees?\b/i;
/** Wording that says there is no such fee. */
const FEE_NEGATED = /\bno\s+(?:early[- ]?)?(?:termination|cancell?ation|cancel|exit)?\s*(?:fees?|charges?|penalt(?:y|ies))\b|\bwithout\b|\bfee[- ]free\b|\bfree\s+to\s+cancel\b/i;
/** A quote about cancelling, not about calling to buy or to learn more. */
const CANCEL_WORDS = /\bcancel\w*|\bterminat\w*|\bend\s+(?:your|the|my)\s+(?:plan|subscription|service|contract|membership)\b/i;
export const FEE_NOT_STATED = "applies (amount not stated)";

/** True when this text says an early-cancellation fee applies and nothing negates it. */
export function saysEarlyFeeApplies(text: string | null | undefined): boolean {
  return !!text && FEE_APPLIES.test(text) && !FEE_NEGATED.test(text);
}

/**
 * The cost of leaving early and the way to cancel, made stable:
 * - a verified quote that says an early-cancellation fee applies, with no
 *   amount, still counts as a fee ("applies (amount not stated)");
 * - with nothing from the model, a lock-in over a month and a page sentence
 *   that says plainly such fees apply give the fee, quoted in the page's words;
 * - a cancel method counts only when its quote is about cancelling.
 */
export function fixExitWording(ex: Extraction, pageText?: string): Extraction {
  const page = pageText === undefined ? null : normaliseForMatch(pageText);
  const onPage = (q: string | null | undefined): boolean =>
    page === null ? !!q : !!q && !hasPlaceholder(q) && quoteAppearsIn(q, page);
  let out = ex;
  const etf = out.early_termination_fee;
  if (etf.value === null && etf.quote && onPage(etf.quote) && saysEarlyFeeApplies(etf.quote)) {
    out = { ...out, early_termination_fee: { value: FEE_NOT_STATED, quote: etf.quote } };
  } else if (etf.value === null && !etf.quote && pageText && (out.commitment_months.value ?? 0) > 1) {
    const sentence = pageText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((t) => t.replace(/\s+/g, " ").trim())
      .find((t) => t.length <= 200 && /\bapply\b/i.test(t) && saysEarlyFeeApplies(t));
    if (sentence) out = { ...out, early_termination_fee: { value: FEE_NOT_STATED, quote: sentence } };
  }
  const cm = out.cancel_method;
  if (cm.value !== null && !(cm.quote && CANCEL_WORDS.test(cm.quote))) {
    out = { ...out, cancel_method: { value: null, quote: null } };
  }
  return out;
}

/** Today's charge buys equipment, a system, installation, setup or activation, not the plan's first period. */
const REQUIRED_PURCHASE =
  /\b(?:equipment|hardware|devices?|system|install(?:ed|ation)?|set[- ]?up|activation)\b/i;

export function isRequiredPurchaseQuote(quote: string | null | undefined): boolean {
  return !!quote && REQUIRED_PURCHASE.test(quote) && /\b(?:purchase|buy|req(?:\.|uired|uires?)?|min(?:\.|imum)?|one[- ]time|fee|cost)\b/i.test(quote);
}

/**
 * A required one-time purchase with a recurring plan reads the same whichever
 * way the model put it: as today's price, or as an added fee with today unset
 * (or today set to the monthly price). Canonical form: today = the purchase,
 * the fee removed; computeCosts then adds every period on top.
 */
export function fixRequiredPurchase(ex: Extraction): Extraction {
  const recurring = ex.recurring_price.value;
  if (recurring === null || ex.billing_period.value === null || ex.billing_period.value === "one_time") return ex;
  const today = ex.price_today.value;
  const idx = ex.added_fees.findIndex(
    (f) => f.amount !== null && f.amount > 0 && (f.percent ?? null) === null && isRequiredPurchaseQuote(`${f.name} ${f.quote ?? ""}`)
  );
  if (idx < 0) return ex;
  const fee = ex.added_fees[idx];
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  if (today !== null && !same(today, recurring) && !same(today, fee.amount as number)) return ex;
  return {
    ...ex,
    price_today: { value: fee.amount, quote: fee.quote || ex.price_today.quote || fee.name },
    added_fees: ex.added_fees.filter((_, i) => i !== idx),
  };
}

/** "2% online store transaction fee" read as $2 becomes a 2% fee with no dollar amount. */
export function percentFee<F extends Extraction["added_fees"][number]>(fee: F): F {
  const n = fee.amount ?? fee.percent ?? null;
  if (n === null) return fee;
  // An explicit dollar amount on the page ("25% booking fee ($20.00)") is kept.
  if (fee.amount != null && new RegExp(`[$€£]\\s*${numberPattern(fee.amount)}(?![\\d])`).test(fee.quote)) return fee;
  const pct = new RegExp(`(?<![\\d.])${numberPattern(n)}\\s*%`).test(fee.quote);
  const dollars = new RegExp(`[$€£]\\s*${numberPattern(n)}(?![\\d])`).test(fee.quote);
  if (fee.percent != null || (pct && !dollars)) return { ...fee, amount: null, percent: fee.percent ?? n };
  return fee;
}
