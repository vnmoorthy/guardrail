"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { needsPastedText } from "@/lib/format";
import { BAD_URL_MESSAGE, normaliseUrlInput } from "@/lib/url-input";
import type { CheckResult } from "@/lib/types";
import { VerdictCard } from "./VerdictCard";

export type ExampleChip = {
  id: string;
  title: string;
  intent: string;
  expected: string | null;
  sourceUrl: string | null;
  text: string;
};

type Mode = "url" | "text";
type Health = { keyConfigured: boolean; model: string } | null;
type CheckError = { message: string; code: string };

const MAX_TEXT = 200_000;

function useElapsed(running: boolean) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    setMs(0);
    const t = setInterval(() => setMs(performance.now() - start), 50);
    return () => clearInterval(t);
  }, [running]);
  return ms;
}

export function Checker({
  examples,
  intro,
  scene,
}: {
  examples: ExampleChip[];
  /** Hero headline block shown above the form. */
  intro?: React.ReactNode;
  /** The checkpoint scene shown beside the form on wide screens. */
  scene?: React.ReactNode;
}) {
  const [mode, setMode] = useState<Mode>("url");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [intent, setIntent] = useState("");
  const [sourceUrl, setSourceUrl] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<CheckError | null>(null);
  const [health, setHealth] = useState<Health>(null);
  const [activeExample, setActiveExample] = useState<string | null>(null);
  /** Set when Guardrail couldn't read a URL (HTTP 424 or no price): the page whose text to paste. */
  const [cantRead, setCantRead] = useState<string | null>(null);
  const elapsed = useElapsed(loading);
  const urlRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const lastBody = useRef<{ url?: string; pageText?: string; intent?: string } | null>(null);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((h) => setHealth({ keyConfigured: Boolean(h.keyConfigured), model: String(h.model ?? "") }))
      .catch(() => setHealth(null));
  }, []);

  const run = useCallback(
    async (body: { url?: string; pageText?: string; intent?: string }) => {
      lastBody.current = body;
      setLoading(true);
      setError(null);
      setResult(null);
      try {
        const res = await fetch("/api/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, source: "web" }),
        });
        const json = await res.json().catch(() => null);
        const fromUrl = Boolean(body.url && !body.pageText);
        if (!res.ok || !json) {
          setError({
            message: json?.error ?? `Guardrail answered HTTP ${res.status}. Try again.`,
            code: json?.code ?? "internal",
          });
          if (fromUrl && (res.status === 424 || json?.code === "fetch_failed")) openPasteBox(body.url!);
          return;
        }
        const checked = json as CheckResult;
        setResult(checked);
        if (fromUrl && needsPastedText(checked)) openPasteBox(body.url!);
      } catch {
        setError({
          message: "Couldn't reach the Guardrail server. Make sure `npm run dev` is still running.",
          code: "network",
        });
      } finally {
        requestAnimationFrame(() =>
          resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
        );
        setLoading(false);
      }
    },
    []
  );

  /**
   * Guardrail couldn't read this page: open the paste box in place, keeping
   * the URL (sent with the pasted text) and the intent. Guardrail never tries
   * to get around a site's bot protection; the person pastes what they see.
   */
  function openPasteBox(pageUrl: string) {
    setMode("text");
    setText("");
    setActiveExample(null);
    setSourceUrl(pageUrl);
    setCantRead(pageUrl);
    requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
  }

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (loading) return;
    const i = intent.trim() || undefined;
    if (mode === "url") {
      const u = url.trim();
      if (!u) {
        setError({ message: "Enter the address of a pricing or checkout page.", code: "bad_input" });
        urlRef.current?.focus();
        return;
      }
      const withScheme = normaliseUrlInput(u);
      if (!withScheme) {
        setError({ message: BAD_URL_MESSAGE, code: "bad_input" });
        urlRef.current?.focus();
        return;
      }
      void run({ url: withScheme, intent: i });
    } else {
      const t = text.trim();
      if (!t) {
        setError({ message: "Paste the text of a pricing or checkout page.", code: "bad_input" });
        textRef.current?.focus();
        return;
      }
      void run({ pageText: t, url: sourceUrl, intent: i });
    }
  }

  function tryExample(ex: ExampleChip) {
    setCantRead(null);
    setMode("text");
    setText(ex.text);
    setIntent(ex.intent);
    setSourceUrl(ex.sourceUrl ?? undefined);
    setActiveExample(ex.id);
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    void run({ pageText: ex.text, url: ex.sourceUrl ?? undefined, intent: ex.intent || undefined });
  }

  function reset() {
    setCantRead(null);
    setResult(null);
    setError(null);
    setActiveExample(null);
    setSourceUrl(undefined);
    setUrl("");
    setText("");
    setIntent("");
    requestAnimationFrame(() => {
      document.getElementById("check")?.scrollIntoView({ behavior: "smooth", block: "start" });
      (mode === "url" ? urlRef.current : textRef.current)?.focus();
    });
  }

  function switchMode(m: Mode) {
    if (m === "url") setCantRead(null);
    setMode(m);
    setError(null);
    requestAnimationFrame(() => (m === "url" ? urlRef.current : textRef.current)?.focus());
  }

  const keyMissing = health !== null && !health.keyConfigured;

  return (
    <>
      <section
        id="check"
        aria-label="Check a purchase before you pay"
        className="hero-grid grid scroll-mt-20 items-start gap-8 pb-10 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-12 lg:pt-10"
      >
        <div className="min-w-0">
          {intro}
          {keyMissing ? (
            <div role="alert" className="mb-4 rounded-xl border border-ask-line bg-ask-soft px-4 py-3 text-sm">
              <p className="font-semibold text-ask">Guardrail isn&apos;t connected to its AI model yet</p>
              <p className="mt-1 text-fg/80">
                Add <code className="font-mono text-[13px]">FIREWORKS_API_KEY</code> to{" "}
                <code className="font-mono text-[13px]">.env.local</code> in the Guardrail folder and restart{" "}
                <code className="font-mono text-[13px]">npm run dev</code>. Your rules, activity log and the
                Connect page work without it — and the replay beside this form is a real saved check.
              </p>
            </div>
          ) : null}
          <form onSubmit={submit} className="card relative p-4 shadow-lift sm:p-5" aria-label="Check a purchase" noValidate>
            <div role="tablist" aria-label="What to check" className="mb-3 inline-flex rounded-lg bg-surface-2 p-1">
              {(["url", "text"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  id={`tab-${m}`}
                  aria-selected={mode === m}
                  aria-controls={`panel-${m}`}
                  onClick={() => switchMode(m)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    mode === m ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
                  }`}
                >
                  {m === "url" ? "Page URL" : "Paste text"}
                </button>
              ))}
            </div>

            {mode === "url" ? (
              <div role="tabpanel" id="panel-url" aria-labelledby="tab-url">
                <label htmlFor="check-url" className="label">
                  Pricing or checkout page
                </label>
                <input
                  ref={urlRef}
                  id="check-url"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck={false}
                  className="field"
                  placeholder="https://www.example.com/pricing"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  aria-describedby="url-help"
                />
                <p id="url-help" className="mt-1.5 text-xs text-subtle">
                  Public pages only. For pages behind a login, paste the text or use the Chrome extension.
                </p>
              </div>
            ) : (
              <div role="tabpanel" id="panel-text" aria-labelledby="tab-text">
                {cantRead ? <CantReadNote url={cantRead} /> : null}
                <label htmlFor="check-text" className="label">
                  Page text
                </label>
                <textarea
                  ref={textRef}
                  id="check-text"
                  className="field min-h-28 resize-y font-[inherit] leading-relaxed"
                  placeholder="Select all on the checkout page (⌘A / Ctrl+A), copy, and paste here."
                  value={text}
                  maxLength={MAX_TEXT}
                  onChange={(e) => {
                    setText(e.target.value);
                    // Keep the URL of a page Guardrail couldn't read; an edited example is no longer that page.
                    if (!cantRead) {
                      setActiveExample(null);
                      setSourceUrl(undefined);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
                  }}
                  aria-describedby={cantRead ? "cant-read-help text-help" : "text-help"}
                />
                <p id="text-help" className="mt-1.5 flex justify-between gap-3 text-xs text-subtle">
                  <span>
                    <span className="kbd">⌘</span> <span className="kbd">Enter</span> to check
                  </span>
                  <span className="tabular-nums">
                    {text.length.toLocaleString()} {text.length === 1 ? "character" : "characters"}
                  </span>
                </p>
              </div>
            )}

            <div className="mt-3">
              <label htmlFor="check-intent" className="label">
                What are you buying? <span className="font-normal text-subtle">(optional)</span>
              </label>
              <input
                id="check-intent"
                className="field"
                placeholder="e.g. the cheapest monthly plan"
                value={intent}
                maxLength={500}
                onChange={(e) => setIntent(e.target.value)}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="submit" className="btn btn-brand btn-lg min-w-44" disabled={loading}>
                {loading ? (
                  <>
                    <span className="animate-pulse-dot h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                    Checking… <span className="tabular-nums">{(elapsed / 1000).toFixed(1)} s</span>
                  </>
                ) : (
                  <>
                    Check before I pay <span aria-hidden="true">→</span>
                  </>
                )}
              </button>
              <span className="text-xs text-subtle">Answers Allow, Ask me or Block — usually in a second or two.</span>
              <span className="sr-only" aria-live="polite">
                {loading ? "Checking the page" : result ? `Verdict: ${result.decision}` : ""}
              </span>
            </div>
            {error?.code === "bad_input" ? (
              <p role="alert" className="mt-3 text-sm font-medium text-block">
                {error.message}
              </p>
            ) : null}
          </form>
        </div>
        {scene ? <div className="min-w-0 lg:pt-2">{scene}</div> : null}
      </section>

      {examples.length > 0 ? (
        <section aria-labelledby="examples-title" className="pb-10">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <h2 id="examples-title" className="text-lg font-semibold tracking-tight">
              Or run a saved real page
            </h2>
            <p className="text-xs text-subtle">Text saved from each merchant&apos;s page on Dec 20, 2026</p>
          </div>
          <ul className="grid gap-3 md:grid-cols-3">
            {examples.map((ex) => {
              const meta = exampleMeta(ex);
              const active = activeExample === ex.id;
              return (
                <li key={ex.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => tryExample(ex)}
                    disabled={loading}
                    aria-pressed={active}
                    aria-label={`${ex.title} — see the check`}
                    className={`card card-lift group hover:border-accent/60 flex h-full w-full flex-col p-4 text-left disabled:cursor-wait disabled:opacity-70 ${
                      active ? "border-fg ring-2 ring-fg" : ""
                    }`}
                  >
                    <span className="flex w-full items-baseline justify-between gap-2">
                      <span className="font-semibold tracking-tight">{meta.merchant}</span>
                      <span className="eyebrow text-[10px] text-subtle">{meta.kind}</span>
                    </span>
                    <span className="mt-3 block rounded-md bg-paper px-2.5 py-2 font-mono text-[12.5px] leading-snug text-paper-fg ring-1 ring-paper-line">
                      <span className="sr-only">The page advertises: </span>“{meta.advertised}”
                    </span>
                    <span className="mt-auto flex items-center gap-1.5 pt-3 text-sm font-medium text-brand group-hover:text-brand-strong">
                      {loading && active ? "Checking…" : "See the check"}
                      <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div ref={resultRef} className="result-anchor scroll-mt-24" aria-live="off">
        {error && error.code !== "bad_input" ? (
          <ErrorPanel
            error={error}
            onPaste={() => switchMode("text")}
            onRetry={lastBody.current ? () => void run(lastBody.current!) : undefined}
            mode={mode}
          />
        ) : null}
        {loading ? <LoadingCard mode={lastBody.current?.pageText ? "text" : "url"} elapsed={elapsed} /> : null}
        {result ? <VerdictCard result={result} onReset={reset} /> : null}
      </div>
    </>
  );
}

function CantReadNote({ url }: { url: string }) {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* keep the raw URL */
  }
  return (
    <div id="cant-read-help" role="status" className="mb-3 rounded-lg border border-ask-line bg-ask-soft px-3 py-2.5 text-sm">
      <p className="font-semibold text-ask">Can&apos;t read this page?</p>
      <p className="mt-0.5 text-fg/85">
        Copy the pricing text from <span className="break-all font-medium">{host}</span> and paste it below. Your
        intent and the page address are kept.
      </p>
      <p className="mt-1 text-xs text-muted">
        Or open the page in Chrome and click the Guardrail extension: it reads the page as you see it.
      </p>
    </div>
  );
}

/** Merchant name and what each saved page advertises (quoted from the saved text). */
function exampleMeta(ex: ExampleChip): { merchant: string; kind: string; advertised: string } {
  const t = ex.title.toLowerCase();
  if (t.includes("adt"))
    return { merchant: "ADT", kind: "Home security", advertised: "Pro Monitoring starts at $49.99" };
  if (t.includes("coursera"))
    return { merchant: "Coursera Plus", kind: "Online courses", advertised: "7-day free trial" };
  if (t.includes("pragmatic"))
    return { merchant: "The Pragmatic Programmer", kind: "Ebook", advertised: "Get all eBook formats here for (USD) $39.99" };
  return { merchant: ex.title, kind: "Saved page", advertised: ex.text.slice(0, 60).trim() + "…" };
}

const STEPS: Record<Mode, { label: string; until: number }[]> = {
  url: [
    { label: "Fetching the page", until: 900 },
    { label: "Reading the price, trial, commitment, fees and add-ons", until: Infinity },
    { label: "Checking them against your rules", until: Infinity },
  ],
  text: [
    { label: "Reading the pasted page", until: 250 },
    { label: "Reading the price, trial, commitment, fees and add-ons", until: Infinity },
    { label: "Checking them against your rules", until: Infinity },
  ],
};

function LoadingCard({ mode, elapsed }: { mode: Mode; elapsed: number }) {
  const steps = STEPS[mode];
  const current = elapsed < steps[0].until ? 0 : 1;
  return (
    <div className="card animate-rise overflow-hidden" role="status" aria-label="Checking the page">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-7">
        <p className="font-semibold">Lifting the fine print off the page…</p>
        <p className="num font-mono text-sm text-muted" aria-hidden="true">
          {(elapsed / 1000).toFixed(1)} s
        </p>
      </div>
      <div className="grid gap-6 px-5 py-5 sm:grid-cols-[1fr_1.2fr] sm:px-7">
        <ol className="space-y-3 text-sm">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                  i < current
                    ? "border-brand bg-brand text-bg"
                    : i === current
                      ? "border-brand text-brand"
                      : "border-line-strong text-subtle"
                }`}
              >
                {i < current ? "✓" : i === current ? <span className="animate-pulse-dot h-1.5 w-1.5 rounded-full bg-current" /> : i + 1}
              </span>
              <span className={i <= current ? "text-fg" : "text-subtle"}>{s.label}</span>
            </li>
          ))}
          {elapsed > 6000 ? (
            <li className="text-xs text-muted">Long pages take a little longer. Still working.</li>
          ) : null}
        </ol>
        <div className="receipt relative overflow-hidden px-4 pt-4" aria-hidden="true">
          <div className="animate-scan pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-transparent via-[#0a7a5a]/20 to-transparent [--scan-distance:120px]" />
          {[78, 92, 60, 85, 70].map((w, i) => (
            <div key={i} className="mb-2.5 h-2.5 rounded bg-[#1d2420]/10" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

const ERROR_TITLE: Record<string, string> = {
  bad_input: "Check the input",
  fetch_failed: "Couldn't read that page",
  key_missing: "AI model not connected",
  llm_failed: "The AI model didn't answer cleanly",
  forbidden: "Request refused",
  busy: "Guardrail is busy",
  network: "Server not reachable",
  internal: "Something went wrong",
};

function ErrorPanel({
  error,
  onPaste,
  onRetry,
  mode,
}: {
  error: CheckError;
  onPaste: () => void;
  onRetry?: () => void;
  mode: Mode;
}) {
  const retryable = ["llm_failed", "busy", "network", "internal", "fetch_failed"].includes(error.code);
  return (
    <div role="alert" className="animate-rise rounded-2xl border border-block-line bg-block-soft px-5 py-4">
      <p className="text-sm font-semibold text-block">{ERROR_TITLE[error.code] ?? ERROR_TITLE.internal}</p>
      <p className="mt-1 text-sm text-fg/85">{error.message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {retryable && onRetry ? (
          <button type="button" className="btn btn-primary h-9" onClick={onRetry}>
            Try again
          </button>
        ) : null}
        {error.code === "fetch_failed" && mode === "url" ? (
          <button type="button" className="btn btn-secondary h-9" onClick={onPaste}>
            Paste the page text instead
          </button>
        ) : null}
        {error.code === "key_missing" ? (
          <Link href="/connect" className="btn btn-secondary h-9">
            See setup
          </Link>
        ) : null}
      </div>
    </div>
  );
}
