"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { comparisonFor, formatUsd, PRICES_READ_ON } from "@/lib/pricing";
import { icsFilename, reminderLeadDays, trialReminderIcs } from "@/lib/ics";
import {
  DECISION_HEADLINE,
  DECISION_LABEL,
  exitLines,
  firstYearLabel,
  RULE_LABEL,
  SEVERITY_LABEL,
  modelName,
  money,
  perPeriod,
  seconds,
  summarise,
} from "@/lib/format";
import type { CheckResult, Decision, Reason, Rules, Severity } from "@/lib/types";
import { priceWords, ruleLimit } from "./verdict-limits";
import { useToast } from "./Toast";
import { Stamp } from "./ui/Stamp";

const TONE: Record<Decision, { box: string; text: string; dot: string }> = {
  ALLOW: { box: "bg-allow-soft border-allow-line", text: "text-allow", dot: "bg-allow" },
  ASK: { box: "bg-ask-soft border-ask-line", text: "text-ask", dot: "bg-ask" },
  BLOCK: { box: "bg-block-soft border-block-line", text: "text-block", dot: "bg-block" },
};

const SEVERITY_TONE: Record<Severity, string> = {
  block: "bg-block-soft text-block border-block-line",
  ask: "bg-ask-soft text-ask border-ask-line",
  info: "bg-surface-2 text-muted border-line",
};

const ORDER: Record<Severity, number> = { block: 0, ask: 1, info: 2 };

export function DecisionIcon({ decision, className = "h-6 w-6" }: { decision: Decision; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="currentColor" opacity="0.14" />
      {decision === "ALLOW" ? (
        <path d="m7.5 12.3 3 3 6-6.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : decision === "ASK" ? (
        <path d="M12 7v6.2M12 16.8v.2" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      ) : (
        <path d="m8.3 8.3 7.4 7.4M15.7 8.3l-7.4 7.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      )}
    </svg>
  );
}

const REASON_TONE: Record<Severity, { mark: string; rule: string }> = {
  block: { mark: "hl hl-block", rule: "text-block border-block-line bg-block-soft" },
  ask: { mark: "hl", rule: "text-ask border-ask-line bg-ask-soft" },
  info: { mark: "hl", rule: "text-muted border-line bg-surface-2" },
};

function ReasonRow({ reason, result, rules }: { reason: Reason; result: CheckResult; rules: Rules | null }) {
  const t = REASON_TONE[reason.severity];
  const lim = ruleLimit(reason, result, rules);
  return (
    <li className="flex gap-3 py-4 first:pt-0 last:pb-0">
      <span
        className={`mt-0.5 h-fit shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${SEVERITY_TONE[reason.severity]}`}
      >
        {SEVERITY_LABEL[reason.severity]}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[15px] leading-snug">{reason.message}</p>
        {reason.evidence ? (
          <blockquote className="rounded-lg bg-paper px-3 py-2 font-mono text-[13px] leading-relaxed text-paper-fg ring-1 ring-paper-line">
            <span className="sr-only">Quoted from the page: </span>
            <mark className={`${t.mark} bg-transparent`}>“{reason.evidence}”</mark>
          </blockquote>
        ) : reason.evidence_unverified ? (
          <p className="text-xs text-ask">
            The model&apos;s quote for this wasn&apos;t found on the page, so it isn&apos;t shown. Check it yourself.
          </p>
        ) : null}
        <p className="text-xs text-subtle">
          <span className="sr-only">Rule: </span>
          <span aria-hidden="true">Rule · </span>
          <span className="font-medium text-muted">{RULE_LABEL[reason.rule] ?? reason.rule}</span>
        </p>
        {lim ? (
          <p className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted" data-testid="rule-limit">
            <span>
              Your limit <span className="font-semibold text-fg">{lim.limit}</span>
            </span>
            {lim.page ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  This page <span className="font-semibold text-fg">{lim.page}</span>
                </span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <Link href={lim.href} className="font-medium text-brand underline-offset-4 hover:underline">
              Change rule<span className="sr-only">: {RULE_LABEL[reason.rule] ?? reason.rule}</span>
            </Link>
          </p>
        ) : null}
      </div>
    </li>
  );
}

function Stat({ label, value, sub, detail }: { label: string; value: string; sub?: string; detail?: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="num mt-1 break-words text-lg font-semibold tracking-tight">{value}</dd>
      {sub ? <dd className="mt-0.5 text-xs text-subtle">{sub}</dd> : null}
      {detail ? (
        <dd className="num mt-1.5 break-words text-xs leading-relaxed text-muted">
          <span className="sr-only">How this is calculated: </span>
          {detail}
        </dd>
      ) : null}
    </div>
  );
}

/** "How do I get out?": refund, cancellation and early-exit cost, each with the page's own words. */
function ExitTerms({ result }: { result: CheckResult }) {
  const lines = exitLines(result);
  return (
    <section aria-labelledby="exit-title" className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <h3 id="exit-title" className="text-base font-semibold">
        How do I get out?
      </h3>
      <dl className="mt-3 divide-y divide-line">
        {lines.map((l) => (
          <div key={l.label} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-sm font-medium text-muted">{l.label}</dt>
            <dd className="min-w-0 space-y-1.5">
              <p className={`text-[15px] leading-snug ${l.quote ? "" : "text-muted"}`}>{l.text}</p>
              {l.quote ? (
                <blockquote className="rounded-lg bg-paper px-3 py-2 font-mono text-[13px] leading-relaxed break-words text-paper-fg ring-1 ring-paper-line">
                  <span className="sr-only">Quoted from the page: </span>“{l.quote}”
                </blockquote>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Plans side by side, priced by code from verified quotes; the cheapest over a year is marked. */
function PlansTable({ result }: { result: CheckResult }) {
  const plans = result.plans ?? [];
  if (plans.length < 2) return null;
  const cur = result.costs.currency;
  return (
    <section aria-labelledby="plans-title">
      <h3 id="plans-title" className="mb-3 text-base font-semibold">
        Plans side by side
      </h3>
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Plans on this page with the price shown, the first-year cost and the page&apos;s own words</caption>
          <thead className="bg-surface-2 text-xs text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium sm:px-4">Plan</th>
              <th scope="col" className="px-3 py-2 text-right font-medium sm:px-4">Price shown</th>
              <th scope="col" className="px-3 py-2 text-right font-medium sm:px-4">First year</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {plans.map((p, i) => (
              <tr key={`${p.name}-${i}`} className={`align-top ${p.cheapest ? "bg-allow-soft" : ""}`}>
                <th scope="row" className="px-3 py-2.5 font-medium sm:px-4">
                  <span className="block">{p.name}</span>
                  {p.cheapest ? (
                    <span className="mt-1 inline-block rounded-md border border-allow-line px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-allow">
                      Cheapest over a year
                    </span>
                  ) : null}
                  <span className="mt-1 block break-words font-mono text-[12px] font-normal text-muted">
                    <span className="sr-only">On the page: </span>“{p.quote}”
                  </span>
                </th>
                <td className="num whitespace-nowrap px-3 py-2.5 text-right sm:px-4">
                  {money(p.price, cur)}
                  {perPeriod(p.period)}
                </td>
                <td className="num whitespace-nowrap px-3 py-2.5 text-right font-semibold sm:px-4">{money(p.first_year, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-subtle">First-year cost at the listed price, worked out by Guardrail, not the model.</p>
    </section>
  );
}

/** costs.first_year_breakdown is optional so the card works with older servers. */
function firstYearBreakdown(costs: unknown): string | undefined {
  const b = (costs as { first_year_breakdown?: unknown } | null | undefined)?.first_year_breakdown;
  if (typeof b === "string" && b.trim()) return b.trim();
  if (Array.isArray(b)) {
    const parts = b.filter((x): x is string => typeof x === "string" && x.trim() !== "");
    return parts.length ? parts.join(" + ") : undefined;
  }
  return undefined;
}

/** One plain-English sentence: the most important thing the check found. */
export function plainSummary(result: CheckResult, reasons: Reason[]): string {
  const top = reasons.find((r) => r.severity !== "info");
  const others = reasons.filter((r) => r.severity !== "info").length - (top ? 1 : 0);
  if (!top) {
    return result.decision === "ALLOW"
      ? "Nothing on this page breaks your rules — the price you see is what you pay."
      : DECISION_HEADLINE[result.decision] + ".";
  }
  const msg = top.message.replace(/\s*\.$/, "");
  return others > 0 ? `${msg} (plus ${others} more ${others === 1 ? "rule" : "rules"} flagged).` : `${msg}.`;
}

/** "The price you see" vs "the first-year cost", as two bars. */
function PriceVsYear({ result }: { result: CheckResult }) {
  const c = result.costs;
  const seen = c.recurring ?? c.due_today;
  const year = c.first_year_total;
  if (seen === null || year === null || year <= 0) return null;
  const seenLabel = c.recurring !== null ? `${money(c.recurring, c.currency)}${perPeriod(c.billing_period)}` : money(seen, c.currency);
  const pct = Math.max(2, Math.min(100, (seen / year) * 100));
  const same = Math.abs(year - seen) < 0.005;
  const tone = TONE[result.decision];
  return (
    <section aria-labelledby="price-vs-year" className="rounded-2xl border border-line bg-surface-2/60 p-4 sm:p-5">
      <h3 id="price-vs-year" className="eyebrow text-subtle">
        The price you see vs the first-year cost
      </h3>
      <div className="mt-3 space-y-3">
        <div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted">Price on the page</span>
            <span className="num font-semibold">{seenLabel}</span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line/70" aria-hidden="true">
            <div className="h-full rounded-full bg-muted/70" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted">What the first year costs{c.first_year_is_minimum ? " (at least)" : ""}</span>
            <span className={`num text-xl font-bold tracking-tight ${tone.text}`}>
              {money(year, c.currency)}
            </span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line/70" aria-hidden="true">
            <div className={`h-full w-full rounded-full ${tone.dot}`} />
          </div>
        </div>
      </div>
      {!same ? (
        <p className="mt-3 text-xs text-muted">
          <span className="num font-semibold text-fg">
            {priceWords(money(seen, c.currency), c.recurring !== null ? c.billing_period : null)}
          </span>{" "}
          on the page.{" "}
          <span className="num font-semibold text-fg">
            {c.first_year_is_minimum ? "At least " : ""}
            {money(year, c.currency)}
          </span>{" "}
          in the first year, estimated at the listed price.
        </p>
      ) : (
        <p className="mt-3 text-xs text-muted">One payment — the price on the page is the whole cost.</p>
      )}
    </section>
  );
}

export function VerdictCard({
  result,
  source = "web",
  onReset,
}: {
  result: CheckResult;
  source?: "web" | "extension";
  onReset: () => void;
}) {
  const toast = useToast();
  const [approved, setApproved] = useState(false);
  const [approving, setApproving] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [bought, setBought] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<Rules | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/rules", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { rules?: Rules } | null) => {
        if (live && j?.rules) setRules(j.rules);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  async function record(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't record that", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    if (await record("/api/log/decline", { id: result.id, declined: true })) {
      setDeclined(true);
      toast("Recorded: you decided not to buy this");
    }
  }

  async function markBought() {
    if (await record("/api/log/purchase", { id: result.id, bought: true })) {
      setBought(true);
      toast("Marked as bought: counted in “Confirmed this month” on Activity");
    }
  }
  const tone = TONE[result.decision];
  const c = result.costs;
  const reasons = [...result.reasons].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const trialDays = result.trial_days ?? 0;

  async function copy() {
    try {
      await navigator.clipboard.writeText(summarise(result));
      toast("Summary copied");
    } catch {
      toast("Couldn't copy — your browser blocked clipboard access", "error");
    }
  }

  function downloadIcs() {
    const title = result.site ?? "Free trial";
    const ics = trialReminderIcs({
      title,
      trialDays,
      url: result.url,
      details: result.extraction.trial_converts_on_or_after.value ?? undefined,
    });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = icsFilename(title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    const lead = reminderLeadDays(trialDays);
    toast(`Reminder saved — ${lead} ${lead === 1 ? "day" : "days"} before the trial ends`);
  }

  async function approve() {
    setApproving(true);
    try {
      const res = await fetch("/api/log/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: result.id, source }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setApproved(true);
      toast("Approved — your override is in the activity log");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't record the approval", "error");
    } finally {
      setApproving(false);
    }
  }

  const summary = plainSummary(result, reasons);
  const fired = [...new Set(reasons.filter((r) => r.severity !== "info").map((r) => RULE_LABEL[r.rule] ?? r.rule))];
  const primaryIsReminder = trialDays > 0;

  return (
    <article className="card scroll-mt-24 overflow-hidden shadow-lift" aria-labelledby="verdict-title">
      <header className={`relative border-b px-5 pb-7 pt-7 sm:px-7 ${tone.box}`}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-muted">
              Guardrail verdict{result.site ? <> · <span className="normal-case tracking-normal">{result.site}</span></> : null}
            </p>
            <p className="mt-1 text-sm text-fg/80">{DECISION_HEADLINE[result.decision]}</p>
          </div>
          <h2 id="verdict-title" className="shrink-0">
            <Stamp verdict={result.decision} size="lg" animate />
          </h2>
        </div>
        <p className="mt-4 max-w-2xl text-xl font-semibold leading-snug tracking-tight text-balance sm:text-[1.75rem]">
          {summary}
        </p>
        <p className="num mt-3 text-xs text-muted" title={`Model time ${seconds(result.llm_latency_ms)}`}>
          Checked in {seconds(result.latency_ms)}
          {fired.length ? <> · {fired.length === 1 ? "Rule" : "Rules"} fired: {fired.join(", ")}</> : null}
        </p>
      </header>

      <div className="space-y-6 px-5 py-6 sm:px-7">
        {result.intent ? (
          <p className="text-sm text-muted">
            For: <span className="text-fg">{result.intent}</span>
          </p>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
          <PriceVsYear result={result} />
          <dl className="grid grid-cols-1 divide-y divide-line rounded-2xl border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:grid-cols-1 lg:divide-x-0 lg:divide-y">
            <Stat label="Due today" value={money(c.due_today, c.currency)} />
            <Stat
              label="Recurring"
              value={c.recurring === null ? "None" : `${money(c.recurring, c.currency)}${perPeriod(c.billing_period)}`}
              sub={c.recurring === null && c.billing_period === "one_time" ? "One-time purchase" : undefined}
            />
            <Stat
              label="First-year total"
              value={firstYearLabel(c)}
              sub={
                c.upfront_charge_unknown
                  ? "The page doesn't show the amount charged up front"
                  : c.usage_based
                    ? "Depends on how much you use"
                    : c.first_year_total === null
                      ? undefined
                      : c.first_year_is_minimum
                        ? "A required cost has no price on the page"
                        : "Estimate at the listed price"
              }
              detail={c.first_year_total === null ? undefined : firstYearBreakdown(c)}
            />
          </dl>
        </div>

        <section aria-labelledby="reasons-title">
          <h3 id="reasons-title" className="mb-4 text-base font-semibold">
            {reasons.length === 0 ? "No catches found" : `What Guardrail found (${reasons.length})`}
          </h3>
          {reasons.length === 0 ? (
            <p className="text-sm text-muted">
              No trial, commitment, cancellation fee, added fees or pre-selected add-ons were found on
              this page, and the price is within your rules.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {reasons.map((r, i) => (
                <ReasonRow key={`${r.rule}-${i}`} reason={r} result={result} rules={rules} />
              ))}
            </ul>
          )}
        </section>

        <ExitTerms result={result} />

        <PlansTable result={result} />

        {result.text_trimmed ? (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
            This page was long, so Guardrail read its opening and its pricing and terms sections.
          </p>
        ) : null}
      </div>

      <footer className="flex flex-col gap-4 border-t border-line bg-surface-2/50 px-5 py-5 sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          {primaryIsReminder ? (
            <button type="button" className="btn btn-brand" onClick={downloadIcs}>
              Download trial reminder (.ics)
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onReset}>
              Check another
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={copy}>
            Copy summary
          </button>
          {primaryIsReminder ? (
            <button type="button" className="btn btn-secondary" onClick={onReset}>
              Check another
            </button>
          ) : null}
          {result.id ? (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto" aria-live="polite">
              {result.decision !== "ALLOW" && !declined ? (
                <button type="button" className="btn btn-ghost" onClick={approve} disabled={approving || approved || busy}>
                  {approved ? "Approved anyway ✓" : approving ? "Recording…" : "Approve anyway"}
                </button>
              ) : null}
              {result.decision !== "ALLOW" && !approved ? (
                <button type="button" className="btn btn-secondary" onClick={decline} disabled={declined || busy}>
                  {declined ? "Not buying ✓" : "Don’t buy"}
                </button>
              ) : null}
              {result.decision === "ALLOW" || approved ? (
                <button type="button" className="btn btn-secondary" onClick={markBought} disabled={bought || busy}>
                  {bought ? "Bought ✓" : "I bought this"}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <p className="text-xs text-subtle">
          Read by {modelName(result.model)} in {seconds(result.llm_latency_ms)} · rules applied by
          Guardrail&apos;s rules engine · guidance only, not financial or legal advice.
        </p>
        <CostReceipt cost={result.cost} />
      </footer>
    </article>
  );
}

/** Non-breaking spaces: a model name or an amount never splits across lines on a phone. */
const nb = (s: string) => s.replace(/ /g, "\u00a0");

/** One quiet receipt line: what the model calls in this check cost, from list prices. */
function CostReceipt({ cost }: { cost: CheckResult["cost"] }) {
  if (!cost) return null;
  const tokens = cost.input_tokens + cost.output_tokens;
  // Recomputed from the token counts so older entries stored with another label are never mislabelled.
  const cmp = comparisonFor(cost);
  const text =
    tokens === 0 && cost.usd === 0
      ? "This check made no model call: $0."
      : `This check cost ${nb(`about ${formatUsd(cost.usd)}`)} on Fireworks. The same tokens on ${nb(cmp.label)}: ${nb(`about ${formatUsd(cmp.usd)}`)}.`;
  return (
    <p
      className="font-mono text-xs leading-snug break-words rounded-lg bg-paper px-3 py-2 text-paper-muted ring-1 ring-paper-line"
      title={`${cost.input_tokens.toLocaleString("en-US")} input tokens (${cost.cached_tokens.toLocaleString("en-US")} cached), ${cost.output_tokens.toLocaleString("en-US")} output tokens. List prices read ${PRICES_READ_ON}; not an invoice.`}
      data-testid="cost-receipt"
    >
      {text}
    </p>
  );
}
