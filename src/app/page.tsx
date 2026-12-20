"use client";

import { useState } from "react";
import type { CheckResult } from "@/lib/types";

const DECISION_STYLES: Record<string, string> = {
  ALLOW: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  ASK: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  BLOCK: "bg-red-500/15 text-red-300 border-red-500/40",
};

function money(n: number | null | undefined) {
  return n === null || n === undefined ? null : `$${n}`;
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [pageText, setPageText] = useState("");
  const [intent, setIntent] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function check() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: url.trim() || undefined,
          pageText: pageText.trim() || undefined,
          intent: intent.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setResult(json as CheckResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const ex = result?.extraction;

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">
        Guardrail<span className="text-emerald-400">.</span>
      </h1>
      <p className="mt-2 text-zinc-400">
        Your money rules, enforced on any AI agent. Paste a checkout or pricing
        page — get <span className="text-emerald-300">ALLOW</span> /{" "}
        <span className="text-amber-300">ASK ME</span> /{" "}
        <span className="text-red-300">BLOCK</span> with evidence.
      </p>

      <div className="mt-8 space-y-3">
        <input
          className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          placeholder="https://example.com/pricing"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <div className="text-center text-xs text-zinc-600">— or paste page text —</div>
        <textarea
          className="h-40 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          placeholder="Paste the checkout / pricing page text here…"
          value={pageText}
          onChange={(e) => setPageText(e.target.value)}
        />
        <input
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2 text-sm placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          placeholder="Intent (optional), e.g. buy the cheapest Photoshop plan"
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
        />
        <button
          onClick={check}
          disabled={loading || (!url.trim() && !pageText.trim())}
          className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
        >
          {loading ? "Reading the fine print…" : "Check this purchase"}
        </button>
      </div>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {result && (
        <section className="mt-8 space-y-4">
          <div
            className={`rounded-xl border px-6 py-5 text-center ${DECISION_STYLES[result.decision]}`}
          >
            <div className="text-3xl font-black tracking-wide">
              {result.decision === "ASK" ? "ASK ME" : result.decision}
            </div>
            <div className="mt-1 text-xs opacity-70">
              {result.reasons.length} reason(s) · {result.latency_ms} ms
              {result.url ? ` · ${result.url}` : ""}
            </div>
          </div>

          {ex && (
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              {[
                ["Price today", money(ex.price_today.value)],
                ["Recurring", money(ex.recurring_price.value)],
                [
                  "Billing",
                  ex.billing_period.value?.replace("_", " ") ?? null,
                ],
                [
                  "Commitment",
                  ex.commitment_months.value
                    ? `${ex.commitment_months.value} mo`
                    : null,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2"
                >
                  <div className="text-zinc-500">{label}</div>
                  <div className="mt-0.5 font-semibold text-zinc-200">
                    {value ?? "—"}
                  </div>
                </div>
              ))}
            </div>
          )}

          <ul className="space-y-2">
            {result.reasons.map((r, i) => (
              <li
                key={i}
                className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-sm"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      r.severity === "block"
                        ? "bg-red-500/20 text-red-300"
                        : r.severity === "ask"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-zinc-500/20 text-zinc-400"
                    }`}
                  >
                    {r.severity}
                  </span>
                  <span className="text-zinc-200">{r.message}</span>
                </div>
                {r.evidence && (
                  <blockquote className="mt-2 border-l-2 border-zinc-700 pl-3 text-xs italic text-zinc-500">
                    “{r.evidence}”
                  </blockquote>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="mt-12 text-center text-[11px] leading-relaxed text-zinc-600">
        Guidance only — not financial or legal advice. Guardrail can misread
        pages; always check the merchant&apos;s own terms. Built with AI coding
        assistance during the Fireworks Ultra-fast Buildathon (Dec 20, 2026).
      </footer>
    </main>
  );
}
