import type { Rules } from "@/lib/types";

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** The rules as one plain-language sentence, listed as clauses so it can be read aloud. */
export function summaryClauses(r: Rules): string[] {
  const out: string[] = [`block anything over ${usd(r.monthly_budget_usd)} (or over ${usd(r.monthly_budget_usd)} a month for a subscription)`];
  if (r.allow_subscriptions === "block") out.push("block every subscription");
  else if (r.allow_subscriptions === "ask") out.push("ask me before any subscription");
  else out.push("let subscriptions through when nothing else is wrong");
  out.push(
    r.max_commitment_months === 1
      ? "only accept plans I can cancel any month"
      : `refuse lock-ins longer than ${r.max_commitment_months} months`
  );
  if (r.block_if_early_termination_fee) out.push("block early-cancellation fees");
  out.push(
    r.max_added_fees_percent === 0
      ? "block any added fee"
      : `block added fees over ${r.max_added_fees_percent}% of the price`
  );
  out.push(r.require_trial_reminder ? "ask me before a free trial turns into a charge" : "just note free trials");
  return out;
}

export function summarySentence(r: Rules): string {
  const c = summaryClauses(r);
  return `Guardrail will ${c.slice(0, -1).join(", ")} and ${c[c.length - 1]}.`;
}
