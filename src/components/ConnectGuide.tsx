"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DECISION_LABEL } from "@/lib/format";
import type { LogEntry } from "@/lib/store";
import type { Decision, Rules } from "@/lib/types";
import { CopyBlock } from "./CopyBlock";
import { judge, SAVED_EXTRACTIONS, topReason } from "./rules/preview";

type Health = { ok: boolean; keyConfigured: boolean; model: string; version: string };
type TabId = "mcp" | "desktop" | "extension";

const STAMP: Record<Decision, string> = { ALLOW: "stamp-allow", ASK: "stamp-ask", BLOCK: "stamp-block" };

const TABS: { id: TabId; label: string }[] = [
  { id: "mcp", label: "Claude Code" },
  { id: "desktop", label: "Claude Desktop" },
  { id: "extension", label: "Chrome extension" },
];

export const TEST_PROMPT =
  "Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus";

const code = (s: string) => <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[13px]">{s}</code>;

function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString();
}

type StepState = "done" | "todo" | "error" | "loading";

function Step({
  n,
  state,
  title,
  children,
  last,
}: {
  n: number;
  state: StepState;
  title: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  const dot =
    state === "done"
      ? "border-allow bg-allow text-bg"
      : state === "error"
        ? "border-block bg-block-soft text-block"
        : "border-line-strong bg-surface text-muted";
  const word = state === "done" ? "Done" : state === "error" ? "Needs attention" : state === "loading" ? "Checking" : "To do";
  return (
    <li className="relative grid grid-cols-[2rem_1fr] gap-x-4 pb-8">
      {!last ? <span aria-hidden="true" className="absolute left-4 top-9 -bottom-0 w-px bg-line" /> : null}
      <span
        aria-hidden="true"
        className={`num z-[1] flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-bold ${dot} ${
          state === "loading" ? "animate-pulse-dot" : ""
        }`}
      >
        {state === "done" ? "✓" : n}
      </span>
      <div className="min-w-0 pt-1">
        <h3 className="font-semibold">
          {title} <span className="sr-only">({word})</span>
        </h3>
        <div className="mt-1.5 text-[15px] text-muted">{children}</div>
      </div>
    </li>
  );
}

export function ConnectGuide({
  claudeCode,
  desktopConfig,
  extensionDir,
}: {
  claudeCode: string;
  desktopConfig: string;
  extensionDir: string;
}) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthFailed, setHealthFailed] = useState(false);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [tab, setTab] = useState<TabId>("mcp");
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ mcp: null, desktop: null, extension: null });
  const tablistRef = useRef<HTMLDivElement>(null);

  const loadHealth = useCallback(async () => {
    setHealthFailed(false);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setHealth((await res.json()) as Health);
    } catch {
      setHealth(null);
      setHealthFailed(true);
    }
  }, []);

  const loadLog = useCallback(async () => {
    try {
      const res = await fetch("/api/log", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setEntries(((await res.json()) as { entries: LogEntry[] }).entries);
    } catch {
      /* the status step already reports an unreachable server */
    }
  }, []);

  useEffect(() => {
    void loadHealth();
    void loadLog();
    fetch("/api/rules", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { rules: Rules } | null) => j && setRules(j.rules))
      .catch(() => {});
    // Watch for the first check from an agent or the extension.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void loadLog();
    }, 4000);
    return () => clearInterval(t);
  }, [loadHealth, loadLog]);

  // /connect#mcp, #desktop and #extension open the matching tab.
  useEffect(() => {
    const fromHash = (scroll: boolean) => {
      const h = window.location.hash.slice(1);
      if (h === "mcp" || h === "desktop" || h === "extension") {
        setTab(h);
        if (scroll) tablistRef.current?.scrollIntoView({ block: "start" });
      }
    };
    fromHash(true);
    const onHash = () => fromHash(true);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function select(id: TabId, focus = false) {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
    if (focus) tabRefs.current[id]?.focus();
  }

  function onTabKey(e: React.KeyboardEvent) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length
      : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    select(TABS[next].id, true);
  }

  const agentCheck = entries?.find((e) => e.kind === "check" && e.source === "mcp") ?? null;
  const extCheck = entries?.find((e) => e.kind === "check" && e.source === "extension") ?? null;
  const latest = tab === "extension" ? extCheck : agentCheck;

  const serverState: StepState = healthFailed ? "error" : health ? "done" : "loading";
  const keyState: StepState = healthFailed ? "error" : !health ? "loading" : health.keyConfigured ? "done" : "error";
  const connectState: StepState = agentCheck || extCheck ? "done" : "todo";

  const adt = SAVED_EXTRACTIONS.find((s) => s.id.includes("adt"));
  const adtVerdict = adt && rules ? judge(adt, rules) : null;
  const adtReason = adtVerdict ? topReason(adtVerdict.reasons) : null;

  return (
    <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ol className="min-w-0" aria-label="Setup steps">
        <Step n={1} state={serverState} title="Guardrail is running on this computer">
          <p aria-live="polite">
            {healthFailed ? (
              <span className="text-block">Not reachable — start it with {code("npm run dev")} in the guardrail folder.</span>
            ) : health ? (
              <span className="font-medium text-fg">Running · v{health.version}</span>
            ) : (
              "Checking…"
            )}
            {health || healthFailed ? (
              <button type="button" className="btn btn-ghost ml-2 h-7 px-2 text-xs" onClick={loadHealth}>
                Refresh
              </button>
            ) : null}
          </p>
        </Step>

        <Step n={2} state={keyState} title="Its AI model is set up">
          <p>
            <span>Fireworks API key</span>:{" "}
            {health ? (
              health.keyConfigured ? (
                <span className="font-medium text-fg">Configured</span>
              ) : (
                <span className="text-block">Missing — add FIREWORKS_API_KEY to .env.local and restart.</span>
              )
            ) : (
              "…"
            )}
          </p>
          {health ? (
            <details className="mt-1 text-sm text-subtle">
              <summary className="cursor-pointer select-none font-medium text-muted hover:text-fg">Which model?</summary>
              <p className="mt-1 break-all font-mono text-[12px]">{health.model}</p>
            </details>
          ) : null}
        </Step>

        <Step n={3} state={connectState} title="Connect Claude or Chrome">
          <div
            ref={tablistRef}
            role="tablist"
            aria-label="Where to connect Guardrail"
            className="mt-2 flex scroll-mt-24 gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1"
            onKeyDown={onTabKey}
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={t.id}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => select(t.id)}
                className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                  tab === t.id ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div id="mcp" role="tabpanel" aria-labelledby="tab-mcp" hidden={tab !== "mcp"} className="mt-4 space-y-3 text-fg">
            <p className="text-muted">Run this once in a terminal. It adds Guardrail as an MCP server for Claude Code.</p>
            <CopyBlock label="Terminal" code={claudeCode} />
            <p className="text-sm text-muted">
              Check it with {code("claude mcp list")} — Guardrail should show as connected. The agent gets six tools:{" "}
              {code("check_purchase")}, {code("compare_options")}, {code("get_rules")}, {code("update_rule")} (stricter
              only), {code("pause_agent_purchases")} (pause only) and {code("purchase_log")}.
            </p>
          </div>

          <div id="desktop" role="tabpanel" aria-labelledby="tab-desktop" hidden={tab !== "desktop"} className="mt-4 space-y-3 text-fg">
            <p className="text-muted">
              In Claude Desktop open Settings → Developer → Edit Config, merge this into{" "}
              {code("claude_desktop_config.json")} (keep any other {code("mcpServers")}), then quit and reopen Claude
              Desktop.
            </p>
            <CopyBlock label="claude_desktop_config.json" code={desktopConfig} />
            <p className="text-sm text-muted">Guardrail&apos;s tools then appear under the tools menu in a new chat.</p>
          </div>

          <div id="extension" role="tabpanel" aria-labelledby="tab-extension" hidden={tab !== "extension"} className="mt-4 space-y-3 text-fg">
            <ol className="list-decimal space-y-2 pl-5 text-[15px] text-muted marker:text-subtle">
              <li>
                Open {code("chrome://extensions")} and turn on <span className="font-medium text-fg">Developer mode</span>{" "}
                (top right).
              </li>
              <li>
                Click <span className="font-medium text-fg">Load unpacked</span> and choose this folder:
              </li>
            </ol>
            <CopyBlock label="Extension folder" code={extensionDir} />
            <ol start={3} className="list-decimal space-y-2 pl-5 text-[15px] text-muted marker:text-subtle">
              <li>Pin Guardrail from the puzzle-piece menu so it&apos;s one click away.</li>
              <li>
                On a checkout or pricing page, open Guardrail and choose{" "}
                <span className="font-medium text-fg">Check this page</span>. Keep this app running — the extension
                talks to it at {code("http://localhost:3000")}.
              </li>
            </ol>
            <p className="text-sm text-muted">
              The extension sends a page to Guardrail only when you click: the toolbar icon, or the small “check before
              you pay” button it shows on checkout and pricing pages.
            </p>
          </div>
        </Step>

        <Step n={4} state={latest ? "done" : "todo"} title="Try it" last>
          {tab === "extension" ? (
            <p>
              Open{" "}
              <a className="font-medium text-brand underline-offset-2 hover:underline" href="https://www.coursera.org/courseraplus" target="_blank" rel="noreferrer">
                the Coursera Plus page
              </a>{" "}
              in Chrome and choose <span className="font-medium text-fg">Check this page</span> in the extension.
            </p>
          ) : (
            <>
              <p>Paste this into {tab === "desktop" ? "a new Claude Desktop chat" : "Claude Code"}:</p>
              <div className="mt-3">
                <CopyBlock label="Test prompt" code={TEST_PROMPT} wrap />
              </div>
              <p className="mt-2 text-sm text-muted">
                Expect <span className="font-medium text-ask">Ask me</span> with the Balanced rules (a free trial that
                turns into a charge) and <span className="font-medium text-block">Block</span> with Strict.
              </p>
            </>
          )}
        </Step>
      </ol>

      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start" aria-labelledby="success-title">
        <div className="surface-ink rounded-2xl p-5 shadow-lift">
          <p className="eyebrow text-ink-muted">What success looks like</p>
          <h2 id="success-title" className="mt-1 text-lg font-semibold">
            {tab === "extension" ? "The popup shows a verdict" : "Claude stops before paying"}
          </h2>
          <ol className="mt-3 space-y-2 text-sm text-ink-muted">
            {tab === "extension" ? (
              <>
                <li>1. The popup reads the page you&apos;re on.</li>
                <li>2. It shows Guardrail&apos;s verdict with the reasons and quotes.</li>
                <li>3. The check appears in Activity, marked Chrome.</li>
              </>
            ) : (
              <>
                <li>
                  1. Claude calls <span className="font-mono text-ink-fg">check_purchase</span> on the Coursera page.
                </li>
                <li>2. Guardrail answers with a verdict; on Ask me or Block, Claude stops and tells you why.</li>
                <li>3. The check appears in Activity, marked AI agent.</li>
              </>
            )}
          </ol>
          {adt && adtVerdict ? (
            <div className="receipt mt-4 px-4 pt-3.5">
              <div className="flex items-start justify-between gap-2">
                <p className="font-sans text-[13px] font-semibold">adt.com</p>
                <span className={`stamp text-[10px] ${STAMP[adtVerdict.decision]}`}>{DECISION_LABEL[adtVerdict.decision]}</span>
              </div>
              <hr className="receipt-rule my-2" />
              <p className="text-[12px] leading-snug">{adtReason?.message}</p>
              <p className="muted mt-2 text-[10.5px]">
                Saved example: the ADT page under your rules, from a recorded check. adt.com now refuses automated
                requests, so it isn&apos;t the live test.
              </p>
            </div>
          ) : null}
        </div>

        <div className="card mt-4 p-4" aria-live="polite">
          <p className="eyebrow text-subtle">Live</p>
          {latest ? (
            <p className="mt-1 text-sm">
              <span className="font-semibold text-allow">It works.</span> Last{" "}
              {tab === "extension" ? "Chrome" : "AI agent"} check {ago(latest.timestamp)}:{" "}
              <span className="font-medium">{latest.site ?? "pasted text"}</span> — {DECISION_LABEL[latest.decision]}.{" "}
              <Link href="/activity" className="text-brand underline-offset-2 hover:underline">
                See it in Activity
              </Link>
            </p>
          ) : (
            <p className="mt-1 flex items-center gap-2 text-sm text-muted">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-ask animate-pulse-dot" />
              Waiting for a check from {tab === "extension" ? "the Chrome extension" : "an AI agent"}…
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
