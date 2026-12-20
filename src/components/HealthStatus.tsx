"use client";

import { useEffect, useState } from "react";

type Health = { ok: boolean; keyConfigured: boolean; model: string; version: string };

export function HealthStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setHealth((await res.json()) as Health);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  const rows: { label: string; value: string; ok: boolean | null }[] = failed
    ? [{ label: "Guardrail server", value: "Not reachable", ok: false }]
    : health
      ? [
          { label: "Guardrail server", value: `Running · v${health.version}`, ok: true },
          {
            label: "Fireworks API key",
            value: health.keyConfigured ? "Configured" : "Missing — add FIREWORKS_API_KEY to .env.local",
            ok: health.keyConfigured,
          },
          { label: "Model", value: health.model, ok: null },
        ]
      : [];

  return (
    <div className="card p-5" aria-live="polite">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Status</h2>
        <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs" onClick={load}>
          Refresh
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="mt-4 h-16 animate-pulse rounded-lg bg-surface-2" />
      ) : (
        <dl className="mt-3 space-y-2.5 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <dt className="flex w-40 shrink-0 items-center gap-2 text-muted">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${r.ok === null ? "bg-subtle" : r.ok ? "bg-allow" : "bg-block"}`}
                />
                {r.label}
              </dt>
              <dd className="min-w-0 break-all font-medium">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
