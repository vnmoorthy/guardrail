"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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

export function Checker({ examples }: { examples: ExampleChip[] }) {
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
  const elapsed = useElapsed(loading);
  const urlRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((h) => setHealth({ keyConfigured: Boolean(h.keyConfigured), model: String(h.model ?? "") }))
      .catch(() => setHealth(null));
  }, []);

  const run = useCallback(
    async (body: { url?: string; pageText?: string; intent?: string }) => {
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
        if (!res.ok || !json) {
          setError({
            message: json?.error ?? `Guardrail answered HTTP ${res.status}. Try again.`,
            code: json?.code ?? "internal",
          });
          return;
        }
        setResult(json as CheckResult);
        requestAnimationFrame(() =>
          resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
        );
      } catch {
        setError({
          message: "Couldn't reach the Guardrail server. Make sure `npm run dev` is still running.",
          code: "network",
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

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
      const withScheme = /^https?:\/\//i.test(u) ? u : `https://${u}`;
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
    setMode("text");
    setText(ex.text);
    setIntent(ex.intent);
    setSourceUrl(ex.sourceUrl ?? undefined);
    setActiveExample(ex.id);
    void run({ pageText: ex.text, url: ex.sourceUrl ?? undefined, intent: ex.intent || undefined });
  }

  function reset() {
    setResult(null);
    setError(null);
    setActiveExample(null);
    setSourceUrl(undefined);
    setUrl("");
    setText("");
    setIntent("");
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      (mode === "url" ? urlRef.current : textRef.current)?.focus();
    });
  }

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    requestAnimationFrame(() => (m === "url" ? urlRef.current : textRef.current)?.focus());
  }

  const keyMissing = health !== null && !health.keyConfigured;

  return (
    <div className="min-w-0 space-y-6">
      {keyMissing ? (
        <div role="alert" className="rounded-xl border border-ask-line bg-ask-soft px-4 py-3 text-sm">
          <p className="font-semibold text-ask">Guardrail isn&apos;t connected to its AI model yet</p>
          <p className="mt-1 text-fg/80">
            Add <code className="font-mono text-[13px]">FIREWORKS_API_KEY</code> to{" "}
            <code className="font-mono text-[13px]">.env.local</code> in the Guardrail folder and restart{" "}
            <code className="font-mono text-[13px]">npm run dev</code>. Your rules, activity log and the
            Connect page work without it.
          </p>
        </div>
      ) : null}

      <form onSubmit={submit} className="card p-4 sm:p-5" aria-label="Check a purchase" noValidate>
        <div role="tablist" aria-label="What to check" className="mb-4 inline-flex rounded-lg bg-surface-2 p-1">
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
            <label htmlFor="check-text" className="label">
              Page text
            </label>
            <textarea
              ref={textRef}
              id="check-text"
              className="field min-h-40 resize-y font-[inherit] leading-relaxed"
              placeholder="Select all on the checkout page (⌘A / Ctrl+A), copy, and paste here."
              value={text}
              maxLength={MAX_TEXT}
              onChange={(e) => {
                setText(e.target.value);
                setActiveExample(null);
                setSourceUrl(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
              }}
              aria-describedby="text-help"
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

        <div className="mt-4">
          <label htmlFor="check-intent" className="label">
            What are you buying? <span className="font-normal text-subtle">(optional)</span>
          </label>
          <input
            id="check-intent"
            className="field"
            placeholder="e.g. the cheapest Photoshop plan"
            value={intent}
            maxLength={500}
            onChange={(e) => setIntent(e.target.value)}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary min-w-36" disabled={loading}>
            {loading ? (
              <>
                <span className="animate-pulse-dot h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                Checking… <span className="tabular-nums">{(elapsed / 1000).toFixed(1)} s</span>
              </>
            ) : (
              "Check before I pay"
            )}
          </button>
          <span className="sr-only" aria-live="polite">
            {loading ? "Checking the page" : result ? `Verdict: ${result.decision}` : ""}
          </span>
        </div>
      </form>

      {examples.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-subtle">
            Or try a saved real page
          </p>
          <ul className="flex flex-wrap gap-2">
            {examples.map((ex) => (
              <li key={ex.id}>
                <button
                  type="button"
                  onClick={() => tryExample(ex)}
                  disabled={loading}
                  aria-pressed={activeExample === ex.id}
                  className={`btn h-auto min-h-9 max-w-full whitespace-normal rounded-full border px-3.5 py-1.5 text-left text-[13px] ${
                    activeExample === ex.id
                      ? "border-fg bg-fg text-bg"
                      : "border-line-strong bg-surface text-fg hover:bg-surface-2"
                  }`}
                >
                  {ex.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div ref={resultRef} className="scroll-mt-24">
        {error ? <ErrorPanel error={error} onPaste={() => switchMode("text")} mode={mode} /> : null}
        {loading ? <LoadingCard /> : null}
        {result ? <VerdictCard result={result} onReset={reset} /> : null}
      </div>
    </div>
  );
}

function LoadingCard() {
  return (
    <div className="card animate-rise space-y-4 p-6" aria-hidden="true">
      <div className="flex items-center gap-4">
        <div className="h-11 w-11 animate-pulse rounded-full bg-surface-2" />
        <div className="flex-1 space-y-2">
          <div className="h-5 w-32 animate-pulse rounded bg-surface-2" />
          <div className="h-3 w-56 animate-pulse rounded bg-surface-2" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-surface-2" />
        ))}
      </div>
      <p className="text-sm text-muted">Reading the terms and checking them against your rules…</p>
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
  mode,
}: {
  error: CheckError;
  onPaste: () => void;
  mode: Mode;
}) {
  return (
    <div role="alert" className="animate-rise rounded-xl border border-block-line bg-block-soft px-4 py-3.5">
      <p className="text-sm font-semibold text-block">{ERROR_TITLE[error.code] ?? ERROR_TITLE.internal}</p>
      <p className="mt-1 text-sm text-fg/85">{error.message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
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
