"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DECISION_LABEL, modelName, money, perPeriod, seconds } from "@/lib/format";
import type { MonthTotal } from "@/lib/controls";
import { COMPARE_MODEL, comparisonFor, formatUsd } from "@/lib/pricing";
import type { LogEntry } from "@/lib/store";
import type { Decision } from "@/lib/types";
import { comingUp, entryPrice, isUndecided, periodOf, undecidedFirst, type ComingUp } from "./activity-utils";
import styles from "./ActivityLog.module.css";
import { useToast } from "./Toast";

type Filter = "all" | Decision | "override";
type SourceFilter = "any" | LogEntry["source"];

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "ALLOW", label: "Allow" },
  { value: "ASK", label: "Ask me" },
  { value: "BLOCK", label: "Block" },
  { value: "override", label: "Approved anyway" },
];

const SOURCE_LABEL: Record<string, string> = {
  web: "Web",
  extension: "Chrome",
  mcp: "AI agent",
  demo: "Demo script",
};

const STAMP: Record<Decision, string> = { ALLOW: "stamp-allow", ASK: "stamp-ask", BLOCK: "stamp-block" };
const TINT: Record<Decision, string> = {
  ALLOW: "bg-allow-soft text-allow",
  ASK: "bg-ask-soft text-ask",
  BLOCK: "bg-block-soft text-block",
};


function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? `Today, ${time}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

const price = entryPrice;

/** Renewals in the next 14 days for purchases you confirmed. Hidden when there are none. */
function ComingUpCard({ items }: { items: ComingUp[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="coming-title" className="card mb-3 px-4 py-3.5">
      <h2 id="coming-title" className="text-xs font-medium text-muted">
        Coming up in the next 14 days
      </h2>
      <ul className="mt-2 divide-y divide-line">
        {items.map((x) => (
          <li key={`${x.id}-${x.date.getTime()}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-semibold">{x.site}</span> renews
            </span>
            <span className="num text-muted">
              <time dateTime={x.date.toISOString().slice(0, 10)} className="font-medium text-fg">
                {x.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
              </time>{" "}
              · {x.amount}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-subtle">
        Counted from the day you marked “I bought this”. A free trial or a different start date moves it.
      </p>
    </section>
  );
}

/** Model cost of the logged checks, from list prices. Only entries with a recorded cost count. */
function AiCostCard({ entries }: { entries: LogEntry[] }) {
  const priced = entries.filter((e) => e.kind === "check" && e.cost);
  if (priced.length === 0) return null;
  const fw = priced.reduce((t, e) => t + (e.cost?.usd ?? 0), 0);
  // Recomputed from stored token counts: older entries saved an Opus figure under their own label.
  const claude = priced.reduce((t, e) => t + (e.cost ? comparisonFor(e.cost).usd : 0), 0);
  const label = COMPARE_MODEL.label;
  const checks = entries.filter((e) => e.kind === "check").length;
  return (
    <section aria-labelledby="ai-cost-title" className="card mb-3 px-4 py-3.5">
      <h2 id="ai-cost-title" className="text-xs font-medium text-muted">
        AI cost of these checks
      </h2>
      <p className="num mt-1 font-mono text-2xl font-bold tracking-tight">{formatUsd(fw)} on Fireworks</p>
      <p className="num mt-0.5 font-mono text-sm text-muted">
        about {formatUsd(claude)} for the same tokens on {label}
      </p>
      <p className="mt-1 text-xs text-subtle">
        Counts {priced.length} of {checks} {checks === 1 ? "check" : "checks"}: the ones with a recorded cost. List
        prices, not an invoice.
      </p>
    </section>
  );
}

const PAGE = 30;

const merchant = (e: LogEntry) => e.site ?? "Pasted page text";
const initial = (e: LogEntry) => (e.site ? e.site.replace(/^www\./, "")[0]?.toUpperCase() ?? "?" : "¶");

function Tile({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className={`num mt-1 text-3xl font-bold tracking-tight ${tone ?? ""}`}>{value}</dd>
      <dd className="mt-0.5 text-xs text-subtle">{hint}</dd>
    </div>
  );
}

/** "Confirmed this month": only what the user marked "I bought this". Never called spent or saved. */
function MonthCard({ month }: { month: MonthTotal }) {
  return (
    <section aria-labelledby="month-title" className="card mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 py-3.5">
      <div>
        <h2 id="month-title" className="text-xs font-medium text-muted">
          Confirmed this month
        </h2>
        <p className="num mt-1 text-3xl font-bold tracking-tight">{money(month.usd, "USD")}</p>
        <p className="mt-0.5 text-xs text-subtle">
          {month.count === 0
            ? "Nothing marked yet. Open a check and choose “I bought this” after you buy."
            : `${month.count} ${month.count === 1 ? "purchase" : "purchases"} you marked “I bought this”, in US dollars`}
        </p>
      </div>
      {month.not_added.length > 0 ? (
        <div className="text-xs text-muted">
          <p className="font-medium">Not added (other currency or no price):</p>
          <ul className="mt-0.5">
            {month.not_added.map((x) => (
              <li key={x.id} className="num">
                {x.site ?? "Pasted page text"} · {x.amount === null ? "no price" : money(x.amount, x.currency)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Actions({ e, onChange }: { e: LogEntry; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function send(url: string, body: unknown, done: (json: { store?: string }) => string) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      toast(done(json));
      onChange();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong", "error");
    } finally {
      setBusy(false);
    }
  }
  if (e.kind !== "check") return null;
  const bought = Boolean(e.purchased_at);
  const declined = Boolean(e.declined_at);
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-5 sm:pl-[4.25rem]">
      {e.decision !== "ALLOW" && !bought ? (
        <button
          type="button"
          className="btn btn-ghost h-9"
          disabled={busy}
          onClick={() =>
            send("/api/log/decline", { id: e.id, declined: !declined }, () =>
              declined ? "Undone: no decision recorded" : "Recorded: you decided not to buy this"
            )
          }
        >
          {declined ? "Undo “Don’t buy”" : "Don’t buy"}
        </button>
      ) : null}
      {declined ? null : (
      <button
        type="button"
        className={`btn h-9 ${bought ? "btn-ghost" : "btn-secondary"}`}
        disabled={busy}
        onClick={() =>
          send("/api/log/purchase", { id: e.id, bought: !bought }, () =>
            bought ? "Unmarked: no longer counted this month" : "Marked as bought: counted in “Confirmed this month”"
          )
        }
      >
        {bought ? "Undo “I bought this”" : "I bought this"}
      </button>
      )}
      {e.url ? (
        <button
          type="button"
          className="btn btn-ghost h-9"
          disabled={busy}
          onClick={() =>
            send("/api/rules/stores", { list: "blocked", action: "add", store: e.url }, (j) =>
              `Blocked ${j.store ?? "this store"}: future checks there are blocked without reading the page`
            )
          }
        >
          Block this store
        </button>
      ) : null}
    </div>
  );
}

/** Approve anyway / Don't buy, shown on undecided Ask-me rows without opening them. */
function Decide({ e, onChange }: { e: LogEntry; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function send(url: string, body: unknown, done: string) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      toast(done);
      onChange();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="flex flex-wrap items-center gap-2 px-4 pb-3.5 sm:px-5 sm:pl-[4.25rem]"
      role="group"
      aria-label={`Decide on ${merchant(e)}`}
    >
      <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-ask">Waiting for you</span>
      <button
        type="button"
        className="btn btn-secondary h-9"
        disabled={busy}
        onClick={() => send("/api/log/decline", { id: e.id, declined: true }, "Recorded: you decided not to buy this")}
      >
        Don’t buy
      </button>
      <button
        type="button"
        className="btn btn-ghost h-9"
        disabled={busy}
        onClick={() => send("/api/log/approve", { id: e.id, source: "web" }, "Approved: your override is in the log")}
      >
        Approve anyway
      </button>
    </div>
  );
}

function Detail({ e, all }: { e: LogEntry; all: LogEntry[] }) {
  const original = e.override_of ? all.find((x) => x.id === e.override_of) : null;
  const rows: [string, React.ReactNode][] = [
    ["Verdict", e.kind === "override" ? `${DECISION_LABEL[e.decision]}, then approved anyway` : DECISION_LABEL[e.decision]],
    ["Reason", e.top_reason ?? "No catches found"],
    ["Asked to", e.intent ?? "—"],
    ["Page", e.url ? <span className="break-all">{e.url}</span> : e.site ?? "Pasted page text (not stored)"],
    ["Due today", money(e.price_today, e.currency ?? "USD")],
    [
      "Recurring",
      e.recurring_price === null ? "—" : `${money(e.recurring_price, e.currency ?? "USD")}${perPeriod(periodOf(e))}`,
    ],
    ["From", SOURCE_LABEL[e.source] ?? e.source],
    ["When", new Date(e.timestamp).toLocaleString()],
  ];
  if (e.purchased_at) rows.push(["You bought it", new Date(e.purchased_at).toLocaleString()]);
  if (e.declined_at) rows.push(["You decided", `Not to buy · ${new Date(e.declined_at).toLocaleString()}`]);
  if (e.kind === "check") {
    rows.push(["Checked in", e.latency_ms !== null ? seconds(e.latency_ms) : "—"]);
    rows.push(["Model", e.model ? modelName(e.model) : "—"]);
  } else if (original) {
    rows.push(["Original check", when(original.timestamp)]);
  }
  return (
    <dl className="grid gap-x-6 gap-y-2 border-t border-dashed border-line px-4 pb-4 pt-3 text-sm sm:grid-cols-[8rem_1fr] sm:px-5 sm:pl-[4.25rem]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-subtle">{k}</dt>
          <dd className="min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ActivityLog() {
  const toast = useToast();
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [month, setMonth] = useState<MonthTotal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [source, setSource] = useState<SourceFilter>("any");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/log", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { entries: LogEntry[]; month?: MonthTotal };
      setEntries(json.entries);
      setMonth(json.month ?? null);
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

  const checks = counts.ALLOW + counts.ASK + counts.BLOCK;
  const sourcesSeen = useMemo(() => [...new Set((entries ?? []).map((e) => e.source))], [entries]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (entries ?? []).filter((e) => {
      const byDecision =
        filter === "all" ? true : filter === "override" ? e.kind === "override" : e.kind === "check" && e.decision === filter;
      if (!byDecision) return false;
      if (source !== "any" && e.source !== source) return false;
      if (!q) return true;
      return [e.site, e.url, e.intent, e.top_reason, SOURCE_LABEL[e.source]]
        .filter(Boolean)
        .some((s) => (s as string).toLowerCase().includes(q));
    });
  }, [entries, filter, source, query]);

  const ordered = useMemo(() => undecidedFirst(shown, entries ?? []), [shown, entries]);
  const upcoming = useMemo(() => comingUp(entries ?? []), [entries]);

  const narrowed = filter !== "all" || source !== "any" || query.trim() !== "";

  function toggle(id: string) {
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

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
      {entries && entries.length > 0 && month ? <MonthCard month={month} /> : null}
      {entries && entries.length > 0 ? <AiCostCard entries={entries} /> : null}
      <ComingUpCard items={upcoming} />
      {entries && entries.length > 0 ? (
        <dl className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
          <Tile
            label="Checks"
            value={checks}
            hint={
              counts.override > 0
                ? `${checks === 1 ? "page" : "pages"} checked; with ${counts.override} ${counts.override === 1 ? "approval" : "approvals"}, ${counts.all} log entries`
                : checks === 1
                  ? "page checked"
                  : "pages checked"
            }
          />
          <Tile label="Blocked" value={counts.BLOCK} hint="broke one of your rules" tone="text-block" />
          <Tile label="Asked you" value={counts.ASK} hint="needed your OK" tone="text-ask" />
          <Tile label="Approved anyway" value={counts.override} hint="you went ahead" />
        </dl>
      ) : null}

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
              {entries ? <span className="num opacity-70">{counts[f.value]}</span> : null}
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

      {entries && entries.length > 0 ? (
        <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_12rem]">
          <input
            type="search"
            className="field"
            placeholder="Search sites, requests and reasons"
            aria-label="Search activity"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="field"
            aria-label="Filter by source"
            value={source}
            onChange={(e) => setSource(e.target.value as SourceFilter)}
          >
            <option value="any">All sources</option>
            {(["web", "extension", "mcp", "demo"] as const)
              .filter((s) => s !== "demo" || sourcesSeen.includes("demo"))
              .map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
          </select>
        </div>
      ) : null}

      {entries === null ? (
        <div className="card space-y-3 p-5" aria-busy="true" aria-label="Loading activity">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-surface-2" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="card overflow-hidden">
          <div className="grid items-center gap-8 px-6 py-10 sm:grid-cols-[1fr_15rem] sm:px-10">
            <div>
              <p className="eyebrow text-brand">Empty log</p>
              <p className="mt-2 text-2xl font-bold tracking-tight">No checks yet</p>
              <p className="mt-2 max-w-md text-muted">
                Each time a page is checked — here, from the Chrome extension, or by an AI agent before it
                buys — the verdict lands in this log. Only the site, the request, the price and the verdict are
                kept, never the page text.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href="/" className="btn btn-primary">
                  Check a page
                </Link>
                <Link href="/connect" className="btn btn-secondary">
                  Connect an agent
                </Link>
              </div>
            </div>
            <div className={`receipt mx-auto w-full max-w-[15rem] px-4 pt-4 ${styles.ghostReceipt}`} aria-hidden="true">
              <p className="font-sans text-[13px] font-semibold">Your first check</p>
              <p className="muted text-[11px]">will appear here</p>
              <hr className="receipt-rule my-2.5" />
              <div className="space-y-1.5">
                <div className="h-2 w-11/12 rounded bg-paper-line" />
                <div className="h-2 w-8/12 rounded bg-paper-line" />
                <div className="h-2 w-10/12 rounded bg-paper-line" />
              </div>
              <span className="stamp stamp-allow mt-3 text-[11px] opacity-40">Allow</span>
            </div>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <div className="card flex flex-col items-center px-6 py-14 text-center">
          <p className="font-medium">Nothing matches this filter</p>
          <p className="mt-1 max-w-sm text-sm text-muted">Try another filter or search to see the rest of your activity.</p>
          {narrowed ? (
            <button
              type="button"
              className="btn btn-secondary mt-4"
              onClick={() => {
                setFilter("all");
                setSource("any");
                setQuery("");
              }}
            >
              Show everything
            </button>
          ) : null}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line" aria-label="Activity entries">
            {ordered.slice(0, limit).map((e) => {
              const isOpen = open.has(e.id);
              const override = e.kind === "override";
              const undecided = entries ? isUndecided(e, entries) : false;
              return (
                <li key={e.id} className={isOpen ? "bg-surface-2/50" : undefined}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`entry-${e.id}`}
                    onClick={() => toggle(e.id)}
                    className="grid w-full grid-cols-[2.5rem_1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3.5 text-left transition-colors hover:bg-surface-2/60 sm:grid-cols-[2.5rem_1fr_auto_auto] sm:gap-x-4 sm:px-5"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-10 w-10 items-center justify-center rounded-xl text-base font-bold ${
                        override ? "bg-surface-2 text-fg" : TINT[e.decision]
                      }`}
                    >
                      {initial(e)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold">
                        {merchant(e)}
                        {e.intent ? <span className="font-normal text-muted"> — {e.intent}</span> : null}
                      </span>
                      <span className="block truncate text-sm text-muted">
                        {override
                          ? `You went ahead despite ${DECISION_LABEL[e.decision]}${e.top_reason ? `: ${e.top_reason}` : ""}`
                          : (e.top_reason ?? "No catches found")}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-subtle">
                        <span className="rounded border border-line px-1.5 py-px font-medium text-muted">
                          {SOURCE_LABEL[e.source] ?? e.source}
                        </span>
                        <span>{when(e.timestamp)}</span>
                        {e.purchased_at ? (
                          <span className="rounded bg-allow-soft px-1.5 py-px font-medium text-allow">Bought</span>
                        ) : e.declined_at ? (
                          <span className="rounded bg-surface-2 px-1.5 py-px font-medium text-muted">Not buying</span>
                        ) : null}
                        <span className="num text-fg sm:hidden">{price(e)}</span>
                      </span>
                    </span>
                    <span className="num hidden text-right text-sm font-medium sm:block">{price(e)}</span>
                    <span className="flex w-24 justify-end">
                      <span className={`stamp text-[10px] ${override ? styles.approved : STAMP[e.decision]}`}>
                        {override ? "Approved" : DECISION_LABEL[e.decision]}
                      </span>
                    </span>
                  </button>
                  {undecided ? <Decide e={e} onChange={load} /> : null}
                  <div id={`entry-${e.id}`} hidden={!isOpen}>
                    {isOpen ? (
                      <>
                        <Detail e={e} all={entries} />
                        <Actions e={e} onChange={load} />
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {shown.length > limit ? (
            <div className="border-t border-line px-4 py-3 text-center">
              <button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + PAGE)}>
                Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
