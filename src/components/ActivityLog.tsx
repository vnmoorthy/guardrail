"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DECISION_LABEL, money, perPeriod, seconds } from "@/lib/format";
import type { LogEntry } from "@/lib/store";
import type { BillingPeriod, Decision } from "@/lib/types";
import { useToast } from "./Toast";

type Filter = "all" | Decision | "override";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "ALLOW", label: "Allow" },
  { value: "ASK", label: "Ask me" },
  { value: "BLOCK", label: "Block" },
  { value: "override", label: "Approved anyway" },
];

const SOURCE_LABEL: Record<string, string> = {
  web: "Web",
  extension: "Extension",
  mcp: "AI agent",
  demo: "Demo script",
};

const BADGE: Record<Decision, string> = {
  ALLOW: "bg-allow-soft text-allow border-allow-line",
  ASK: "bg-ask-soft text-ask border-ask-line",
  BLOCK: "bg-block-soft text-block border-block-line",
};

const PERIODS = new Set(["one_time", "weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual", "other"]);

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? `Today, ${time}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

function price(e: LogEntry) {
  if (e.recurring_price !== null) {
    const p = PERIODS.has(e.billing_period ?? "") ? (e.billing_period as BillingPeriod) : null;
    return `${money(e.recurring_price, e.currency ?? "USD")}${perPeriod(p)}`;
  }
  return e.price_today !== null ? money(e.price_today, e.currency ?? "USD") : "—";
}

export function ActivityLog() {
  const toast = useToast();
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/log", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { entries: LogEntry[] };
      setEntries(json.entries);
      setError(null);
    } catch {
      setError("Couldn't load the activity log. Make sure the Guardrail server is running.");
    }
  }, []);

  useEffect(() => {
    void load();
    // New checks from agents and the extension show up without a reload.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5000);
    return () => clearInterval(t);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, ALLOW: 0, ASK: 0, BLOCK: 0, override: 0 };
    for (const e of entries ?? []) {
      c.all++;
      if (e.kind === "override") c.override++;
      else c[e.decision]++;
    }
    return c;
  }, [entries]);

  const shown = useMemo(
    () =>
      (entries ?? []).filter((e) =>
        filter === "all" ? true : filter === "override" ? e.kind === "override" : e.kind === "check" && e.decision === filter
      ),
    [entries, filter]
  );

  async function clear() {
    setClearing(true);
    try {
      const res = await fetch("/api/log", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setEntries([]);
      setConfirmClear(false);
      toast("Activity log cleared");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't clear the log", "error");
    } finally {
      setClearing(false);
    }
  }

  if (error && !entries) {
    return (
      <div role="alert" className="mt-8 rounded-xl border border-block-line bg-block-soft px-4 py-3 text-sm">
        <p className="text-fg/85">{error}</p>
        <button type="button" className="btn btn-secondary mt-3 h-9" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="mt-8">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Filter by decision" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`btn h-8 rounded-full border px-3 text-[13px] ${
                filter === f.value
                  ? "border-fg bg-fg text-bg"
                  : "border-line-strong bg-surface text-muted hover:text-fg"
              }`}
            >
              {f.label}
              {entries ? <span className="tabular-nums opacity-70">{counts[f.value]}</span> : null}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {confirmClear ? (
            <>
              <span className="text-sm text-muted">Delete all {counts.all} entries?</span>
              <button type="button" className="btn btn-danger h-9" onClick={clear} disabled={clearing}>
                {clearing ? "Clearing…" : "Clear log"}
              </button>
              <button type="button" className="btn btn-ghost h-9" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-ghost h-9"
              onClick={() => setConfirmClear(true)}
              disabled={!entries || entries.length === 0}
            >
              Clear log
            </button>
          )}
        </div>
      </div>

      {entries === null ? (
        <div className="card space-y-3 p-5" aria-busy="true" aria-label="Loading activity">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="card flex flex-col items-center px-6 py-14 text-center">
          <p className="font-medium">{entries.length === 0 ? "No checks yet" : "Nothing matches this filter"}</p>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {entries.length === 0
              ? "Checks from this site, the Chrome extension and AI agents will appear here."
              : "Try another filter to see the rest of your activity."}
          </p>
          {entries.length === 0 ? (
            <Link href="/" className="btn btn-primary mt-5">
              Check a page
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {shown.map((e) => (
              <li key={e.id} className="grid gap-x-4 gap-y-1 px-4 py-3.5 sm:grid-cols-[7.5rem_1fr_auto] sm:items-center sm:px-5">
                <div className="flex items-center gap-2 sm:block">
                  <span
                    className={`inline-flex rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                      e.kind === "override" ? "border-line-strong bg-surface-2 text-fg" : BADGE[e.decision]
                    }`}
                  >
                    {e.kind === "override" ? "Approved" : DECISION_LABEL[e.decision]}
                  </span>
                  <span className="text-xs text-subtle sm:mt-1 sm:block">{when(e.timestamp)}</span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">
                    {e.site ?? "Pasted page text"}
                    {e.intent ? <span className="font-normal text-muted"> — {e.intent}</span> : null}
                  </p>
                  <p className="truncate text-sm text-muted">
                    {e.kind === "override"
                      ? `You went ahead despite ${DECISION_LABEL[e.decision]}${e.top_reason ? `: ${e.top_reason}` : ""}`
                      : (e.top_reason ?? "No catches found")}
                  </p>
                </div>
                <div className="flex gap-3 text-xs text-subtle sm:flex-col sm:items-end sm:gap-0.5 sm:text-right">
                  <span className="tabular-nums text-sm text-fg">{price(e)}</span>
                  <span>
                    {SOURCE_LABEL[e.source] ?? e.source}
                    {e.latency_ms !== null ? ` · ${seconds(e.latency_ms)}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
