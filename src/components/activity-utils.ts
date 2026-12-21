import { money, perPeriod } from "@/lib/format";
import type { LogEntry } from "@/lib/store";
import type { BillingPeriod } from "@/lib/types";

const PERIODS = new Set(["one_time", "weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual", "other"]);
export const periodOf = (e: Pick<LogEntry, "billing_period">) =>
  PERIODS.has(e.billing_period ?? "") ? (e.billing_period as BillingPeriod) : null;

/** "$599.00 today, then $49.99/mo" when both exist and differ; otherwise the one price. */
export function entryPrice(e: Pick<LogEntry, "price_today" | "recurring_price" | "billing_period" | "currency">): string {
  const cur = e.currency ?? "USD";
  const rec = e.recurring_price !== null ? `${money(e.recurring_price, cur)}${perPeriod(periodOf(e))}` : null;
  if (rec && e.price_today !== null && Math.abs(e.price_today - (e.recurring_price ?? 0)) > 0.005) {
    return `${money(e.price_today, cur)} today, then ${rec}`;
  }
  if (rec) return rec;
  return e.price_today !== null ? money(e.price_today, cur) : "—";
}

/** An Ask-me check the user hasn't decided on yet: no approval, no "Don't buy", not bought. */
export function isUndecided(e: LogEntry, all: LogEntry[]): boolean {
  return (
    e.kind === "check" &&
    e.decision === "ASK" &&
    !e.purchased_at &&
    !e.declined_at &&
    !all.some((x) => x.kind === "override" && x.override_of === e.id)
  );
}

/** Undecided Ask-me items first (newest first among them), the rest in their original order. */
export function undecidedFirst(shown: LogEntry[], all: LogEntry[]): LogEntry[] {
  const top = shown.filter((e) => isUndecided(e, all));
  if (top.length === 0) return shown;
  const ids = new Set(top.map((e) => e.id));
  return [...top, ...shown.filter((e) => !ids.has(e.id))];
}

const STEP: Partial<Record<BillingPeriod, { months?: number; days?: number }>> = {
  weekly: { days: 7 },
  biweekly: { days: 14 },
  monthly: { months: 1 },
  quarterly: { months: 3 },
  semiannual: { months: 6 },
  annual: { months: 12 },
};

/** Add n periods on the calendar (Jan 31 + 1 month = Feb 28/29, never Mar 3). */
function addPeriods(start: Date, step: { months?: number; days?: number }, n: number): Date {
  if (step.days) {
    const d = new Date(start);
    d.setDate(d.getDate() + step.days * n);
    return d;
  }
  const months = (step.months ?? 0) * n;
  const y = start.getFullYear();
  const m = start.getMonth() + months;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(start.getDate(), last), start.getHours(), start.getMinutes());
}

export type ComingUp = { id: string; site: string; date: Date; amount: string };

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Renewals in the next `days` days (today included) for purchases the user
 * confirmed with "I bought this", counted on the calendar from the day they
 * marked it bought.
 */
export function comingUp(entries: LogEntry[], now = new Date(), days = 14): ComingUp[] {
  const today = startOfDay(now);
  const end = new Date(today);
  end.setDate(end.getDate() + days);
  const out: ComingUp[] = [];
  for (const e of entries) {
    if (e.kind !== "check" || !e.purchased_at || e.recurring_price === null) continue;
    const p = periodOf(e);
    const step = p ? STEP[p] : undefined;
    if (!step) continue;
    const bought = new Date(e.purchased_at);
    if (Number.isNaN(bought.getTime())) continue;
    let n = 1;
    let next = addPeriods(bought, step, n);
    while (startOfDay(next) < today && n < 2000) next = addPeriods(bought, step, ++n);
    if (startOfDay(next) <= end) {
      out.push({
        id: e.id,
        site: e.site ?? "Pasted page text",
        date: startOfDay(next),
        amount: `${money(e.recurring_price, e.currency ?? "USD")}${perPeriod(p)}`,
      });
    }
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}
