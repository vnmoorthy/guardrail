"use client";

import { useEffect, useMemo, useState } from "react";
import type { Rules } from "@/lib/types";
import { Switch } from "./Switch";
import { useToast } from "./Toast";

type Draft = {
  monthly_budget_usd: string;
  allow_subscriptions: Rules["allow_subscriptions"];
  max_commitment_months: string;
  block_if_early_termination_fee: boolean;
  max_added_fees_percent: string;
  require_trial_reminder: boolean;
};

const toDraft = (r: Rules): Draft => ({
  ...r,
  monthly_budget_usd: String(r.monthly_budget_usd),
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
    },
  };
}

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
    <div className="grid gap-3 py-5 sm:grid-cols-[1fr_15rem] sm:items-start sm:gap-8">
      <div>
        <label id={`${id}-label`} htmlFor={id} className="font-medium">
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

function NumberField({
  id,
  value,
  onChange,
  prefix,
  suffix,
  error,
  step,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  error?: string;
  step?: string;
}) {
  return (
    <div className="relative">
      {prefix ? (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span>
      ) : null}
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        className={`field tabular-nums ${prefix ? "pl-7" : ""} ${suffix ? "pr-20" : ""}`}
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

  const { rules: valid, errors } = useMemo(() => (draft ? validate(draft) : { errors: {} as Errors }), [draft]);
  const dirty = Boolean(draft && saved && JSON.stringify(validate(draft).rules ?? draft) !== JSON.stringify(saved));
  const isDefault = Boolean(saved && defaults && JSON.stringify(saved) === JSON.stringify(defaults));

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
        body: JSON.stringify(valid),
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
      toast("Rules reset to the defaults");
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

  if (!draft) {
    return (
      <div className="card mt-8 space-y-6 p-6" aria-busy="true" aria-label="Loading your rules">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
        ))}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="mt-8" noValidate>
      <div className="card divide-y divide-line px-5 sm:px-6">
        <Row
          id="rule-budget"
          title="Spending limit per purchase"
          help="Blocks anything that costs more than this — the one-time price, or the monthly cost of a subscription (annual plans are divided by 12)."
          error={err("monthly_budget_usd")}
        >
          <NumberField
            id="rule-budget"
            prefix="$"
            step="1"
            value={draft.monthly_budget_usd}
            onChange={(v) => set("monthly_budget_usd", v)}
            error={err("monthly_budget_usd")}
          />
        </Row>

        <fieldset className="grid gap-3 py-5 sm:grid-cols-[1fr_15rem] sm:items-start sm:gap-8">
          <div>
            <legend className="font-medium">Subscriptions</legend>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {SUBSCRIPTION_OPTIONS.find((o) => o.value === draft.allow_subscriptions)?.hint}
            </p>
          </div>
          <div className="grid grid-cols-3 rounded-lg bg-surface-2 p-1" role="radiogroup" aria-label="Subscriptions">
            {SUBSCRIPTION_OPTIONS.map((o) => (
              <label
                key={o.value}
                className={`cursor-pointer rounded-md px-2 py-1.5 text-center text-sm font-medium transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${
                  draft.allow_subscriptions === o.value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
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
          <NumberField
            id="rule-commitment"
            suffix={draft.max_commitment_months === "1" ? "month" : "months"}
            step="1"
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
          <NumberField
            id="rule-fees"
            suffix="% of price"
            step="1"
            value={draft.max_added_fees_percent}
            onChange={(v) => set("max_added_fees_percent", v)}
            error={err("max_added_fees_percent")}
          />
        </Row>

        <div className="flex items-start justify-between gap-6 py-5">
          <div>
            <p id="rule-etf-label" className="font-medium">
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

        <div className="flex items-start justify-between gap-6 py-5">
          <div>
            <p id="rule-trial-label" className="font-medium">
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

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={saving || !dirty}>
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
          <span className="text-sm text-subtle">All changes saved</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {confirmReset ? (
            <>
              <span className="text-sm text-muted">Reset every rule?</span>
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
    </form>
  );
}
