"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RULE_LABEL, money, seconds } from "@/lib/format";
import { ADT_CHECKED_ON, ADT_REPLAY } from "./adt-replay";

/*
 * The "checkpoint" scene: a step-by-step replay of the real ADT check saved in
 * adt-replay.ts. Every element is always rendered (only opacity changes), so
 * the scene never shifts layout. With reduced motion it shows the final state.
 */

const R = ADT_REPLAY;
const FIRED = R.reasons.filter((r) => r.severity === "block");
// Steps: 0 request · 1 receipt · 2..(2+n-1) highlights · then totals · then stamp
const HL_START = 2;
const TOTALS = HL_START + FIRED.length;
const STAMP = TOTALS + 1;
const LAST = STAMP;
const STEP_MS = [700, 800, 750, 750, 750, 700, 0];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function CheckpointReplay() {
  const reduced = usePrefersReducedMotion();
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const replay = useCallback(() => setRun((n) => n + 1), []);

  useEffect(() => {
    if (reduced) {
      setStep(LAST);
      return;
    }
    setStep(0);
    let s = 0;
    const tick = () => {
      s += 1;
      setStep(s);
      if (s < LAST) timer.current = setTimeout(tick, STEP_MS[s] ?? 700);
    };
    timer.current = setTimeout(tick, 500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [run, reduced]);

  const on = (n: number) => step >= n;
  const fade = (n: number) =>
    `transition-[opacity,transform] duration-500 ease-out ${on(n) ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1.5"}`;

  return (
    <figure
      className="surface-ink relative overflow-hidden rounded-3xl p-5 shadow-lift ring-1 ring-black/5 sm:p-6 dark:ring-white/12"
      aria-labelledby="replay-caption"
    >
      {/* faint grid texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      <figcaption id="replay-caption" className="relative flex flex-wrap items-center justify-between gap-2">
        <span className="eyebrow inline-flex items-center gap-2 text-ink-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-accent ring-4 ring-accent/25" aria-hidden="true" />
          Replay of a real check
        </span>
        <span className="text-xs text-ink-muted">
          {/* Cost: ADT row of docs/SAVINGS.md (01-annual-contract-adt-monitoring, $0.0005). */}
          {R.site} · {ADT_CHECKED_ON} · {seconds(R.latency_ms)} · $0.0005 on Fireworks
        </span>
      </figcaption>

      {/* 1. The agent's request */}
      <div className={`relative mt-4 ${fade(0)}`}>
        <p className="eyebrow text-[10px] text-accent">Agent → check_purchase</p>
        <p className="mt-1.5 inline-block rounded-2xl rounded-tl-sm bg-white/8 px-3.5 py-2 text-sm text-ink-fg ring-1 ring-white/10">
          “{R.intent}”
        </p>
      </div>

      <div aria-hidden="true" className={`barrier relative mt-4 ${on(1) ? "is-down" : ""}`}>
        <span className="barrier-post" />
        <span className="barrier-arm" />
        <span className="barrier-post" />
      </div>

      {/* 2. The receipt: what the page says, fine print lifted out */}
      <div className={`relative mt-4 ${fade(1)}`}>
        <div className="receipt px-4 pt-4 sm:px-5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-bold tracking-tight">ADT · Pro Monitoring</span>
            <span className="muted text-[11px]">adt.com</span>
          </div>
          <p className="muted mt-0.5 text-[11px]">What the page advertises</p>
          <p className="mt-1 max-w-[58%] text-sm font-bold leading-snug sm:text-[15px]">“Pro Monitoring starts at $49.99”</p>
          <hr className="receipt-rule my-3" />
          <p className="muted text-[11px]">The fine print, quoted from the page</p>
          <ul className="mt-1.5 space-y-2">
            {FIRED.map((r, i) => (
              <li key={r.rule} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className={`hl hl-block hl-anim ${on(HL_START + i) ? "is-on" : ""}`}>“{r.evidence}”</span>
                </span>
                <span
                  className={`shrink-0 rounded border border-[#b42318]/40 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-[#b42318] transition-opacity duration-300 ${
                    on(HL_START + i) ? "opacity-100" : "opacity-0"
                  }`}
                >
                  {RULE_LABEL[r.rule] ?? r.rule}
                </span>
              </li>
            ))}
          </ul>
          <hr className="receipt-rule my-3" />
          <div className={`space-y-0.5 ${fade(TOTALS)}`}>
            <div className="flex justify-between gap-3">
              <span>Due today</span>
              <span className="num">{money(R.costs.due_today)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>Then monthly</span>
              <span className="num">{money(R.costs.recurring)}/mo</span>
            </div>
            <div className="flex justify-between gap-3 font-bold">
              <span>First year</span>
              <span className="num">{money(R.costs.first_year_total)}</span>
            </div>
          </div>
          {/* 3. The stamp */}
          <div className="pointer-events-none absolute right-3 top-10 sm:right-5" aria-hidden="true">
            <span
              className={`stamp stamp-block text-2xl sm:text-3xl ${on(STAMP) ? (reduced ? "" : "animate-stamp") : "opacity-0"}`}
            >
              Block
            </span>
          </div>
        </div>
      </div>

      <div className="relative mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <p>
          {FIRED.length} of your rules fired · read by the model in {seconds(R.llm_latency_ms)}
        </p>
        {!reduced ? (
          <button
            type="button"
            onClick={replay}
            disabled={step < LAST}
            className="rounded-md px-2 py-1 font-medium text-ink-fg underline decoration-white/30 underline-offset-4 hover:decoration-white disabled:opacity-40"
          >
            Replay
          </button>
        ) : null}
      </div>
      <p className="sr-only">
        Guardrail read the ADT monitoring page and answered Block: {FIRED.map((r) => r.message).join(" ")}
      </p>
    </figure>
  );
}
