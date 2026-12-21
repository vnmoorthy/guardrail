"use client";

import { useState } from "react";
import { icsFilename, reminderLeadDays, trialReminderIcs } from "@/lib/ics";
import {
  DECISION_HEADLINE,
  DECISION_LABEL,
  RULE_LABEL,
  SEVERITY_LABEL,
  modelName,
  money,
  perPeriod,
  seconds,
  summarise,
} from "@/lib/format";
import type { CheckResult, Decision, Reason, Severity } from "@/lib/types";
import { useToast } from "./Toast";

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

function ReasonRow({ reason }: { reason: Reason }) {
  return (
    <li className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
      <span
        className={`mt-0.5 h-fit shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${SEVERITY_TONE[reason.severity]}`}
      >
        {SEVERITY_LABEL[reason.severity]}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-[15px] leading-snug">{reason.message}</p>
        {reason.evidence ? (
          <blockquote className="border-l-2 border-line-strong pl-3 text-sm leading-relaxed text-muted">
            <span className="sr-only">Quoted from the page: </span>“{reason.evidence}”
          </blockquote>
        ) : reason.evidence_unverified ? (
          <p className="text-xs text-ask">
            The model&apos;s quote for this wasn&apos;t found on the page, so it isn&apos;t shown. Check it yourself.
          </p>
        ) : null}
        <p className="text-xs text-subtle">Rule: {RULE_LABEL[reason.rule] ?? reason.rule}</p>
      </div>
    </li>
  );
}

function Stat({ label, value, sub, detail }: { label: string; value: string; sub?: string; detail?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface px-4 py-3">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 break-words text-lg font-semibold tabular-nums tracking-tight">{value}</dd>
      {sub ? <dd className="mt-0.5 text-xs text-subtle">{sub}</dd> : null}
      {detail ? (
        <dd className="mt-1.5 break-words border-t border-line pt-1.5 text-xs leading-relaxed text-muted tabular-nums">
          <span className="sr-only">How this is calculated: </span>
          {detail}
        </dd>
      ) : null}
    </div>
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

  return (
    <article className="card animate-rise scroll-mt-24 overflow-hidden" aria-labelledby="verdict-title">
      <header className={`flex flex-wrap items-center gap-4 border-b px-5 py-5 sm:px-6 ${tone.box}`}>
        <span className={tone.text}>
          <DecisionIcon decision={result.decision} className="h-11 w-11" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="verdict-title" className={`text-2xl font-bold tracking-tight sm:text-3xl ${tone.text}`}>
            {DECISION_LABEL[result.decision]}
          </h2>
          <p className="mt-0.5 text-sm text-fg/80">
            {DECISION_HEADLINE[result.decision]}
            {result.site ? <> · <span className="font-medium">{result.site}</span></> : null}
          </p>
        </div>
        <p className="text-xs text-muted tabular-nums" title={`Model time ${seconds(result.llm_latency_ms)}`}>
          {seconds(result.latency_ms)}
        </p>
      </header>

      <div className="space-y-6 px-5 py-5 sm:px-6">
        {result.intent ? (
          <p className="text-sm text-muted">
            For: <span className="text-fg">{result.intent}</span>
          </p>
        ) : null}

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Due today" value={money(c.due_today, c.currency)} />
          <Stat
            label="Recurring"
            value={c.recurring === null ? "None" : `${money(c.recurring, c.currency)}${perPeriod(c.billing_period)}`}
            sub={c.recurring === null && c.billing_period === "one_time" ? "One-time purchase" : undefined}
          />
          <Stat
            label="First-year total"
            value={money(c.first_year_total, c.currency)}
            sub={c.first_year_total === null ? undefined : "Estimate at the listed price"}
            detail={c.first_year_total === null ? undefined : firstYearBreakdown(c)}
          />
        </dl>

        <section aria-labelledby="reasons-title">
          <h3 id="reasons-title" className="mb-3 text-sm font-semibold">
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
                <ReasonRow key={`${r.rule}-${i}`} reason={r} />
              ))}
            </ul>
          )}
        </section>

        {result.text_trimmed ? (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
            This page was long, so Guardrail read its opening and its pricing and terms sections.
          </p>
        ) : null}
      </div>

      <footer className="flex flex-col gap-4 border-t border-line bg-surface-2/50 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" onClick={copy}>
            Copy summary
          </button>
          {trialDays > 0 ? (
            <button type="button" className="btn btn-secondary" onClick={downloadIcs}>
              Download trial reminder (.ics)
            </button>
          ) : null}
          {result.decision !== "ALLOW" && result.id ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={approve}
              disabled={approving || approved}
              aria-live="polite"
            >
              {approved ? "Approved anyway ✓" : approving ? "Recording…" : "Approve anyway"}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost sm:ml-auto" onClick={onReset}>
            Check another
          </button>
        </div>
        <p className="text-xs text-subtle">
          Read by {modelName(result.model)} in {seconds(result.llm_latency_ms)} · rules applied by
          Guardrail&apos;s rules engine · guidance only, not financial or legal advice.
        </p>
      </footer>
    </article>
  );
}
