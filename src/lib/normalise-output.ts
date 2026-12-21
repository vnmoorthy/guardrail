/**
 * Repair harmless gaps in the model's JSON before strict validation, so one
 * sloppy item doesn't fail a whole check. Nothing is invented:
 * - other_catches without a name or quote are dropped (they are only notes);
 * - fees and pre-ticked add-ons are kept without a quote, because dropping one
 *   could hide a reason to block. They are later shown as unverified;
 * - blank strings and a bare null field mean "not found".
 * Answers that are really malformed still fail validation and are retried.
 */
const EVIDENCED = [
  "price_today",
  "recurring_price",
  "billing_period",
  "trial_converts_on_or_after",
  "trial_days",
  "commitment_months",
  "early_termination_fee",
  "cancel_method",
  "auto_renew",
  "billed_upfront_total",
  "upfront_months",
  "usage_based",
  "trial_requires_card",
  "refund_window",
] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function normaliseModelOutput(data: unknown): unknown {
  if (!isObj(data)) return data;
  const out: Obj = { ...data };

  for (const key of EVIDENCED) {
    const field = out[key];
    if (field === null) {
      out[key] = { value: null, quote: null };
    } else if (isObj(field)) {
      const value = field.value === undefined || field.value === "" ? null : field.value;
      out[key] = { ...field, value, quote: text(field.quote) || null };
    }
  }

  const items = (v: unknown): unknown => (v === null || v === undefined ? [] : Array.isArray(v) ? v.filter(isObj) : v);
  const mapItems = (v: unknown, f: (item: Obj) => Obj): unknown => {
    const list = items(v);
    return Array.isArray(list) ? list.map(f) : list;
  };
  out.pre_ticked_addons = mapItems(out.pre_ticked_addons, (i) => ({
    ...i,
    name: text(i.name) || "Unnamed add-on",
    price_impact: typeof i.price_impact === "number" ? String(i.price_impact) : text(i.price_impact) || null,
    quote: text(i.quote),
  }));
  out.added_fees = mapItems(out.added_fees, (i) => ({
    ...i,
    name: text(i.name) || "Unnamed fee",
    amount: i.amount ?? null,
    percent: typeof i.percent === "number" ? i.percent : null,
    quote: text(i.quote),
  }));
  // Plans: keep only rows with a name and a numeric price; at most 4.
  const plans = items(out.plans);
  out.plans = Array.isArray(plans)
    ? plans
        .filter((i: Obj) => text(i.name) && typeof i.price === "number" && Number.isFinite(i.price))
        .slice(0, 4)
        .map((i: Obj) => ({ ...i, name: text(i.name), quote: text(i.quote) }))
    : plans;
  const catches = items(out.other_catches);
  out.other_catches = Array.isArray(catches)
    ? catches.filter((i: Obj) => text(i.name) && text(i.quote))
    : catches;
  return out;
}
