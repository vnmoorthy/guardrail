"use client";

import { useEffect, useMemo, useState } from "react";
import type { Rules } from "@/lib/types";
import { RulesPreview } from "./rules/RulesPreview";
import { SpendingControls } from "./rules/SpendingControls";
import { summarySentence } from "./rules/summary";
import { Switch } from "./Switch";
import { useToast } from "./Toast";

type Draft = {
  monthly_budget_usd: string;
  allow_subscriptions: Rules["allow_subscriptions"];
  max_commitment_months: string;
  block_if_early_termination_fee: boolean;
  max_added_fees_percent: string;
  require_trial_reminder: boolean;
  monthly_total_on: boolean;
  monthly_total_usd: string;
};

const toDraft = (r: Rules): Draft => ({
  monthly_budget_usd: String(r.monthly_budget_usd),
  allow_subscriptions: r.allow_subscriptions,
  block_if_early_termination_fee: r.block_if_early_termination_fee,
  require_trial_reminder: r.require_trial_reminder,
  monthly_total_on: Boolean(r.monthly_total_usd),
  monthly_total_usd: r.monthly_total_usd ? String(r.monthly_total_usd) : "",
  max_commitment_months: String(r.max_commitment_months),
  max_added_fees_percent: String(r.max_added_fees_percent),
});

type Errors = Partial<Record<keyof Draft, string>>;

function validate(d: Draft): { rules?: Rules; errors: Errors } {
  const errors: Errors = {};
  const budget = Number(d.monthly_budget_usd);
  if (d.monthly_budget_usd.trim() === "" || !Number.isFinite(budget) || budget <= 0) {
    errors.monthly_budget_usd = "Enter an amount above $0.";
  } else if (budget > 1_000_000) {
    errors.monthly_budget_usd = "Enter an amount up to $1,000,000.";
  }
  const months = Number(d.max_commitment_months);
  if (!Number.isInteger(months) || months < 1 || months > 120) {
    errors.max_commitment_months = "Enter a whole number of months from 1 to 120.";
  }
  const pct = Number(d.max_added_fees_percent);
  if (d.max_added_fees_percent.trim() === "" || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    errors.max_added_fees_percent = "Enter a percentage from 0 to 100.";
  }
  const total = Number(d.monthly_total_usd);
  if (d.monthly_total_on && (d.monthly_total_usd.trim() === "" || !Number.isFinite(total) || total <= 0 || total > 1_000_000)) {
    errors.monthly_total_usd = "Enter an amount from $1 to $1,000,000, or turn the monthly total off.";
  }
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    rules: {
      monthly_budget_usd: Math.round(budget * 100) / 100,
      allow_subscriptions: d.allow_subscriptions,
      max_commitment_months: months,
      block_if_early_termination_fee: d.block_if_early_termination_fee,
      max_added_fees_percent: pct,
      require_trial_reminder: d.require_trial_reminder,
      monthly_total_usd: d.monthly_total_on ? Math.round(total * 100) / 100 : null,
    },
  };
}

/** The rules this form saves with "Save rules" (store lists and the pause save at once, on their own). */
const formPart = (r: Rules) => ({
  monthly_budget_usd: r.monthly_budget_usd,
  allow_subscriptions: r.allow_subscriptions,
  max_commitment_months: r.max_commitment_months,
  block_if_early_termination_fee: r.block_if_early_termination_fee,
  max_added_fees_percent: r.max_added_fees_percent,
  require_trial_reminder: r.require_trial_reminder,
  monthly_total_usd: r.monthly_total_usd ?? null,
});

/** Presets compare and set the six original rules only. */
const same = (a: Rules | null | undefined, b: Rules | null | undefined) =>
  Boolean(a && b && JSON.stringify({ ...formPart(a), monthly_total_usd: null }) === JSON.stringify({ ...formPart(b), monthly_total_usd: null }));

type PresetId = "strict" | "balanced" | "relaxed";

const PRESETS: { id: PresetId; name: string; blurb: string; rules?: Rules }[] = [
  {
    id: "strict",
    name: "Strict",
    blurb: "$50 limit, no subscriptions, no lock-ins.",
    rules: {
      monthly_budget_usd: 50,
      allow_subscriptions: "block",
      max_commitment_months: 1,
      block_if_early_termination_fee: true,
      max_added_fees_percent: 5,
      require_trial_reminder: true,
    },
  },
  // Balanced is the server's defaults (rules.json), filled in once loaded.
  { id: "balanced", name: "Balanced", blurb: "The defaults: ask before subscriptions and trials." },
  {
    id: "relaxed",
    name: "Relaxed",
    blurb: "$250 limit, subscriptions OK, up to a year.",
    rules: {
      monthly_budget_usd: 250,
      allow_subscriptions: "allow",
      max_commitment_months: 12,
      block_if_early_termination_fee: false,
      max_added_fees_percent: 15,
      require_trial_reminder: false,
    },
  },
];

const SUBSCRIPTION_OPTIONS: { value: Rules["allow_subscriptions"]; label: string; hint: string }[] = [
  { value: "allow", label: "Allow", hint: "Subscriptions pass if every other rule passes." },
  { value: "ask", label: "Ask me", hint: "Any recurring charge needs your OK." },
  { value: "block", label: "Block", hint: "Never sign up for recurring charges." },
];

function Row({
  title,
  id,
  help,
  error,
  children,
}: {
  title: string;
  id: string;
  help: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-3 py-6 sm:grid-cols-[1fr_16rem] sm:items-start sm:gap-8">
      <div>
        <label id={`${id}-label`} htmlFor={id} className="font-semibold">
          {title}
        </label>
        <p id={`${id}-help`} className="mt-1 text-sm leading-relaxed text-muted">
          {help}
        </p>
      </div>
      <div>
        {children}
        {error ? (
          <p id={`${id}-error`} className="mt-1.5 text-sm text-block">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** A slider for the common range plus a number box for exact (or out-of-range) values. */
function SliderField({
  id,
  value,
  onChange,
  min,
  max,
  step,
  prefix,
  suffix,
  error,
  format,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  step: number;
  prefix?: string;
  suffix?: string;
  error?: string;
  format: (n: number) => string;
}) {
  const n = Number(value);
  const sliderValue = Number.isFinite(n) && value.trim() !== "" ? Math.min(max, Math.max(min, n)) : min;
  return (
    <div>
      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span>
        ) : null}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          className={`field num text-lg font-semibold ${prefix ? "pl-7" : ""} ${suffix ? "pr-24" : ""}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
        />
        {suffix ? (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">
            {suffix}
          </span>
        ) : null}
      </div>
      <input
        id={`${id}-range`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={sliderValue}
        onChange={(e) => onChange(e.target.value)}
        aria-labelledby={`${id}-label`}
        aria-valuetext={Number.isFinite(n) ? format(n) : undefined}
        className="mt-3 block w-full accent-[var(--brand)]"
      />
      <div className="mt-0.5 flex justify-between text-[11px] text-subtle num" aria-hidden="true">
        <span>{format(min)}</span>
        <span>{format(max)}+</span>
      </div>
    </div>
  );
}

export function RulesForm() {
  const toast = useToast();
  const [saved, setSaved] = useState<Rules | null>(null);
  const [defaults, setDefaults] = useState<Rules | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function load() {
    setLoadError(null);
    try {
      const res = await fetch("/api/rules", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { rules: Rules; defaults: Rules };
      setSaved(json.rules);
      setDefaults(json.defaults);
      setDraft(toDraft(json.rules));
    } catch {
      setLoadError("Couldn't load your rules. Make sure the Guardrail server is running.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // "Change rule" links from a verdict (/rules#rule-budget): the form loads
  // after the page, so scroll to and focus that rule once it is rendered.
  const ready = draft !== null;
  useEffect(() => {
    if (!ready || !window.location.hash) return;
    const el = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    if (el.matches("input, button, select, textarea, [tabindex]")) (el as HTMLElement).focus({ preventScroll: true });
  }, [ready]);

  const { rules: valid, errors } = useMemo(() => (draft ? validate(draft) : { errors: {} as Errors }), [draft]);
  const dirty = Boolean(
    draft && saved && (valid ? JSON.stringify(formPart(valid)) !== JSON.stringify(formPart(saved)) : true)
  );
  // Reset also un-pauses agents and clears the store lists and monthly total,
  // so it stays available while any of those is set.
  const isDefault = Boolean(
    saved &&
      defaults &&
      JSON.stringify(formPart(saved)) === JSON.stringify(formPart(defaults)) &&
      !saved.agent_purchases_paused &&
      !saved.blocked_stores?.length &&
      !saved.trusted_stores?.length
  );
  const presets = PRESETS.map((p) => ({ ...p, rules: p.id === "balanced" ? defaults ?? undefined : p.rules }));
  const activePreset = presets.find((p) => same(p.rules, valid))?.id ?? null;
  /** What the summary and preview describe: the draft if it is valid, else the saved rules. */
  const shown = valid ?? saved;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const err = (k: keyof Draft) => (showErrors ? errors[k] : undefined);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!valid) {
      toast("Fix the highlighted fields first", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/rules", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(formPart(valid)),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setSaved(json.rules);
      setDraft(toDraft(json.rules));
      setShowErrors(false);
      toast("Rules saved — every new check uses them");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save your rules", "error");
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    setSaving(true);
    try {
      const res = await fetch("/api/rules/reset", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setSaved(json.rules);
      setDraft(toDraft(json.rules));
      setShowErrors(false);
      setConfirmReset(false);
      toast("Reset: default rules, agents un-paused, store lists and monthly total cleared");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't reset your rules", "error");
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <div role="alert" className="mt-8 rounded-xl border border-block-line bg-block-soft px-4 py-3 text-sm">
        <p className="text-fg/85">{loadError}</p>
        <button type="button" className="btn btn-secondary mt-3 h-9" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  if (!draft || !shown) {
    return (
      <div className="card mt-8 space-y-6 p-6" aria-busy="true" aria-label="Loading your rules">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-6">
    <form onSubmit={save} noValidate>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-6">
          {/* The rules in one sentence. */}
          <section aria-labelledby="rules-summary-title" className="surface-ink rounded-2xl p-6 shadow-lift sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="rules-summary-title" className="eyebrow text-ink-muted">
                In plain words
              </h2>
              {dirty ? (
                <span className="eyebrow rounded-full bg-[color-mix(in_oklab,var(--ask)_22%,transparent)] px-2.5 py-1 text-[#f4c56e]">
                  Not saved yet
                </span>
              ) : null}
            </div>
            <p className="mt-3 text-lg leading-relaxed text-pretty sm:text-xl" aria-live="polite">
              {summarySentence(shown)
                .split(/(\$[\d,.]+(?: a month)?|\d+%|\d+ months|any month)/)
                .map((part, i) =>
                  i % 2 ? (
                    <mark key={i} className="hl num bg-transparent font-semibold">
                      {part}
                    </mark>
                  ) : (
                    part
                  )
                )}
            </p>
          </section>

          {/* Presets fill the fields; Save still applies them. */}
          <fieldset>
            <legend className="font-semibold">Start from a preset</legend>
            <p className="mt-1 text-sm text-muted">Presets fill in the rules below. Nothing changes until you save.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={activePreset === p.id}
                  disabled={!p.rules}
                  onClick={() => {
                    if (!p.rules) return;
                    const rules = p.rules;
                    setDraft((d) =>
                      d ? { ...toDraft(rules), monthly_total_on: d.monthly_total_on, monthly_total_usd: d.monthly_total_usd } : d
                    );
                    setShowErrors(false);
                  }}
                  className={`card card-lift rounded-xl px-4 py-3 text-left ${
                    activePreset === p.id ? "border-brand! ring-2 ring-[var(--ring)]/30" : ""
                  }`}
                >
                  <span className="flex items-center justify-between font-semibold">
                    {p.name}
                    {activePreset === p.id ? (
                      <span className="eyebrow text-brand" aria-hidden="true">
                        Selected
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">{p.blurb}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="card divide-y divide-line px-5 sm:px-6">
            <Row
              id="rule-budget"
              title="Spending limit per purchase"
              help="Blocks anything that costs more than this — the one-time price, or the monthly cost of a subscription (annual plans are divided by 12)."
              error={err("monthly_budget_usd")}
            >
              <SliderField
                id="rule-budget"
                prefix="$"
                min={5}
                max={500}
                step={5}
                format={(n) => `$${n}`}
                value={draft.monthly_budget_usd}
                onChange={(v) => set("monthly_budget_usd", v)}
                error={err("monthly_budget_usd")}
              />
            </Row>

            <div className="grid gap-3 py-6 sm:grid-cols-[1fr_16rem] sm:items-start sm:gap-8">
              <div>
                <p id="rule-month-total-label" className="font-semibold">
                  Monthly total
                </p>
                <p id="rule-month-total-help" className="mt-1 text-sm leading-relaxed text-muted">
                  Blocks a purchase that would take this month&apos;s confirmed purchases over this amount.
                  Only what you mark “I bought this” on the Activity page counts, in US dollars.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <Switch
                    id="rule-month-total-on"
                    checked={draft.monthly_total_on}
                    onChange={(v) =>
                      setDraft((d) =>
                        (d ? { ...d, monthly_total_on: v } : d)
                      )
                    }
                    labelledBy="rule-month-total-label"
                    describedBy="rule-month-total-help"
                  />
                  <span className="text-sm text-muted">{draft.monthly_total_on ? "On" : "Off"}</span>
                </div>
                {draft.monthly_total_on ? (
                  <div className="relative mt-3">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">$</span>
                    <input
                      id="rule-month-total"
                      type="number"
                      inputMode="decimal"
                      min={1}
                      step={10}
                      className="field num pl-7 pr-20 text-lg font-semibold"
                      aria-label="Monthly total in US dollars"
                      value={draft.monthly_total_usd}
                      onChange={(e) => set("monthly_total_usd", e.target.value)}
                      aria-invalid={err("monthly_total_usd") ? true : undefined}
                      aria-describedby={`rule-month-total-help${err("monthly_total_usd") ? " rule-month-total-error" : ""}`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">
                      a month
                    </span>
                  </div>
                ) : null}
                {err("monthly_total_usd") ? (
                  <p id="rule-month-total-error" className="mt-1.5 text-sm text-block">
                    {err("monthly_total_usd")}
                  </p>
                ) : null}
              </div>
            </div>

            <fieldset id="rule-subscriptions" className="grid scroll-mt-24 gap-3 py-6 sm:grid-cols-[1fr_16rem] sm:items-start sm:gap-8">
              <div>
                <legend className="font-semibold">Subscriptions</legend>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {SUBSCRIPTION_OPTIONS.find((o) => o.value === draft.allow_subscriptions)?.hint}
                </p>
              </div>
              <div className="grid grid-cols-3 rounded-xl bg-surface-2 p-1" role="radiogroup" aria-label="Subscriptions">
                {SUBSCRIPTION_OPTIONS.map((o) => (
                  <label
                    key={o.value}
                    className={`cursor-pointer rounded-lg px-2 py-2 text-center text-sm font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${
                      draft.allow_subscriptions === o.value
                        ? `bg-surface shadow-sm ${o.value === "allow" ? "text-allow" : o.value === "ask" ? "text-ask" : "text-block"}`
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    <input
                      type="radio"
                      name="allow_subscriptions"
                      value={o.value}
                      checked={draft.allow_subscriptions === o.value}
                      onChange={() => set("allow_subscriptions", o.value)}
                      className="sr-only"
                    />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <Row
              id="rule-commitment"
              title="Longest commitment"
              help="Blocks plans that lock you in for longer, like an “annual plan, billed monthly”. 1 month means cancel-anytime only."
              error={err("max_commitment_months")}
            >
              <SliderField
                id="rule-commitment"
                suffix={draft.max_commitment_months === "1" ? "month" : "months"}
                min={1}
                max={36}
                step={1}
                format={(n) => `${n} mo`}
                value={draft.max_commitment_months}
                onChange={(v) => set("max_commitment_months", v)}
                error={err("max_commitment_months")}
              />
            </Row>

            <Row
              id="rule-fees"
              title="Added fees limit"
              help="Blocks purchases where mandatory extra fees (service, activation, resort…) add more than this share of the price. Fees within the limit are noted."
              error={err("max_added_fees_percent")}
            >
              <SliderField
                id="rule-fees"
                suffix="% of price"
                min={0}
                max={50}
                step={1}
                format={(n) => `${n}%`}
                value={draft.max_added_fees_percent}
                onChange={(v) => set("max_added_fees_percent", v)}
                error={err("max_added_fees_percent")}
              />
            </Row>

            <div className="flex items-start justify-between gap-6 py-6">
              <div>
                <p id="rule-etf-label" className="font-semibold">
                  Block early-termination fees
                </p>
                <p id="rule-etf-help" className="mt-1 text-sm leading-relaxed text-muted">
                  Any fee for cancelling before the term ends is a Block.
                </p>
              </div>
              <Switch
                id="rule-etf"
                checked={draft.block_if_early_termination_fee}
                onChange={(v) => set("block_if_early_termination_fee", v)}
                labelledBy="rule-etf-label"
                describedBy="rule-etf-help"
              />
            </div>

            <div className="flex items-start justify-between gap-6 py-6">
              <div>
                <p id="rule-trial-label" className="font-semibold">
                  Ask before free trials
                </p>
                <p id="rule-trial-help" className="mt-1 text-sm leading-relaxed text-muted">
                  A trial that turns into a charge needs your OK, and you get a calendar reminder to cancel
                  in time. Off: trials are noted but don&apos;t change the answer.
                </p>
              </div>
              <Switch
                id="rule-trial"
                checked={draft.require_trial_reminder}
                onChange={(v) => set("require_trial_reminder", v)}
                labelledBy="rule-trial-label"
                describedBy="rule-trial-help"
              />
            </div>
          </div>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <RulesPreview draft={shown} saved={saved} dirty={dirty} />
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-line bg-bg/90 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary btn-lg" disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save rules"}
          </button>
          {dirty ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (saved) setDraft(toDraft(saved));
                setShowErrors(false);
              }}
            >
              Discard changes
            </button>
          ) : (
            <span className="text-sm text-subtle max-sm:sr-only">All changes saved</span>
          )}
          <div className="ml-auto flex items-center gap-2">
            {confirmReset ? (
              <>
                <span className="text-sm text-muted">
                  Reset every rule to the defaults, un-pause agents, and clear blocked stores, trusted stores and the monthly total?
                </span>
                <button type="button" className="btn btn-danger h-9" onClick={reset} disabled={saving}>
                  Reset
                </button>
                <button type="button" className="btn btn-ghost h-9" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmReset(true)}
                disabled={saving || isDefault}
                title={isDefault ? "Your rules are already the defaults" : undefined}
              >
                Reset to defaults
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
    {saved ? (
      <section aria-labelledby="spending-controls-title" className="mt-12 border-t border-line pt-10">
        <h2 id="spending-controls-title" className="text-2xl font-bold tracking-tight">
          Spending controls
        </h2>
        <p className="mt-1 mb-6 max-w-2xl text-muted text-pretty">
          These save on their own, right away: pause every agent purchase, or list stores to always block or always allow.
        </p>
        <SpendingControls saved={saved} onSaved={setSaved} />
      </section>
    ) : null}
    </div>
  );
}
