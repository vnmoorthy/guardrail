import type { Extraction } from "../src/lib/types";
import { DEFAULT_RULES } from "../src/lib/store";

const none = { value: null, quote: null };

/** An extraction with nothing found; override fields per test. */
export function extraction(over: Partial<Extraction> = {}): Extraction {
  return {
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
    ...over,
  };
}

export const ev = <T>(value: T, quote = `quote for ${String(value)}`) => ({ value, quote });

export const rules = (over: Partial<typeof DEFAULT_RULES> = {}) => ({ ...DEFAULT_RULES, ...over });
