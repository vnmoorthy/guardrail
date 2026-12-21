import Link from "next/link";
import { Checker } from "@/components/Checker";
import { CheckpointReplay } from "@/components/home/CheckpointReplay";
import { ADT_CHECKED_ON, ADT_REPLAY } from "@/components/home/adt-replay";
import { Stamp } from "@/components/ui/Stamp";
import { RULE_LABEL, money } from "@/lib/format";
import { loadExamples } from "@/lib/examples";

export const dynamic = "force-dynamic";

const R = ADT_REPLAY;
const commitment = R.reasons.find((r) => r.rule === "max_commitment_months")!;
const etf = R.reasons.find((r) => r.rule === "block_if_early_termination_fee")!;

/** The tool result Claude receives, in the MCP server's own format (mcp/server.ts). */
const MCP_RESULT = [
  `DECISION: BLOCK — ${R.site} (${R.latency_ms} ms)`,
  `Costs: due today ${money(R.costs.due_today)} · recurring ${money(R.costs.recurring)} monthly · est. first year ${money(R.costs.first_year_total)}`,
  ...R.reasons
    .filter((r) => r.severity === "block")
    .map((r) => `[BLOCK] ${r.message}\n    evidence: "${r.evidence}"`),
  "STOP: do not complete this purchase. Show the user the reasons above and let them decide.",
];

const SURFACES = [
  {
    title: "AI agents",
    tag: "MCP",
    body: "Claude Code, Claude Desktop and other MCP clients call check_purchase before buying and stop on Ask or Block.",
    href: "/connect#mcp",
    cta: "Connect an agent",
  },
  {
    title: "Chrome extension",
    tag: "Browser",
    body: "Check the page you're on — including checked boxes and selected options — with one click.",
    href: "/connect#extension",
    cta: "Install the extension",
  },
  {
    title: "Right here",
    tag: "Web",
    body: "Paste a link or the page text. Every check from every surface lands in one activity log.",
    href: "/activity",
    cta: "Open activity",
  },
];

const LIMITS = [
  "It only sees what's on the page or the text you give it. Prices a site draws in the browser after loading (Adobe's plans page, for one) can't be read from a URL — paste the text or use the extension.",
  "The AI model can misread a page. Every quote is checked against the page text and unverified quotes are never shown as evidence, but a catch the model missed won't appear at all.",
  "It doesn't hold your card or stop a payment by itself. Agents are told to stop on Ask or Block; a person can always approve anyway, and that override is logged.",
  "It's guidance, not financial or legal advice. The first-year total is an estimate at the listed price, before tax.",
];

export default async function Home() {
  const examples = await loadExamples();
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <Checker
        examples={examples.map(({ id, title, intent, expected, sourceUrl, text }) => ({
          id,
          title,
          intent,
          expected,
          sourceUrl,
          text,
        }))}
        intro={
          <div className="mb-6">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted">
              <span className="h-2 w-2 rounded-full bg-accent ring-4 ring-accent/25" aria-hidden="true" />
              A checkpoint before you — or your agent — pay
            </p>
            <h1 className="text-[2.6rem] font-extrabold leading-[0.98] tracking-[-0.042em] text-balance sm:text-[3.5rem] xl:text-[3.9rem]">
              Your money rules, enforced on <span className="mark">every AI agent.</span>
            </h1>
            <p className="mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-muted text-pretty">
              It reads the checkout page before your agent pays and finds the trials, lock-ins and added
              fees. Then it answers{" "}
              <span className="font-semibold text-allow">Allow</span>,{" "}
              <span className="font-semibold text-ask">Ask me</span> or{" "}
              <span className="font-semibold text-block">Block</span>, with quotes from the page as proof.
            </p>
          </div>
        }
        scene={<CheckpointReplay />}
      />

      {/* How it works, told as a receipt */}
      <section aria-labelledby="how-title" className="border-t border-line py-20">
        <p className="eyebrow text-brand">How a check works</p>
        <h2 id="how-title" className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          Read the page. Check your rules. Stamp the answer.
        </h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          <li className="flex flex-col">
            <p className="text-sm font-semibold">
              <span className="num mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-accent font-mono text-xs font-extrabold text-accent-fg">01</span>Reads the real terms
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              A fast Fireworks-hosted model pulls out the price, trial, commitment, cancellation
              terms, added fees and pre-selected add-ons — each with a quote from the page.
            </p>
            <div className="receipt mt-5 px-4 pt-4">
              <p className="muted text-[11px]">Quoted from adt.com</p>
              <p className="mt-2">
                <span className="hl">“{commitment.evidence}”</span>
              </p>
              <p className="mt-2">
                <span className="hl">“{etf.evidence}”</span>
              </p>
            </div>
          </li>
          <li className="flex flex-col">
            <p className="text-sm font-semibold">
              <span className="num mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-accent font-mono text-xs font-extrabold text-accent-fg">02</span>Checks them against your rules
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Plain code, not the AI, compares those terms with the rules you set. Same terms, same
              answer, every time.
            </p>
            <div className="receipt mt-5 px-4 pt-4">
              <p className="muted text-[11px]">Your rules</p>
              <div className="mt-2 space-y-1.5">
                {R.reasons
                  .filter((r) => r.severity === "block")
                  .map((r) => (
                    <div key={r.rule} className="flex justify-between gap-3">
                      <span>{RULE_LABEL[r.rule]}</span>
                      <span className="font-bold text-[#b42318]">✕ fails</span>
                    </div>
                  ))}
              </div>
            </div>
          </li>
          <li className="flex flex-col">
            <p className="text-sm font-semibold">
              <span className="num mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-accent font-mono text-xs font-extrabold text-accent-fg">03</span>Answers before money moves
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Allow, Ask me or Block, with the reasons and quotes behind them. Quotes that can&apos;t
              be found on the page are flagged, never shown as evidence.
            </p>
            <div className="receipt mt-5 flex min-h-[7.5rem] items-center justify-center gap-4 px-4 pt-4">
              <Stamp verdict="ALLOW" size="sm" />
              <Stamp verdict="ASK" size="sm" />
              <Stamp verdict="BLOCK" size="md" />
            </div>
          </li>
        </ol>
      </section>

      {/* The agent story */}
      <section aria-labelledby="agent-title" className="surface-ink -mx-4 rounded-none px-4 py-20 sm:mx-0 sm:rounded-3xl sm:px-10 dark:ring-1 dark:ring-white/12">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.25fr] lg:items-center">
          <div>
            <p className="eyebrow text-accent">For AI agents</p>
            <h2 id="agent-title" className="mt-2 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Your agent asks first. Guardrail answers.
            </h2>
            <p className="mt-4 leading-relaxed text-ink-muted">
              Add Guardrail to Claude Code or any MCP client. Before it buys anything, the agent calls{" "}
              <code className="font-mono text-ink-fg">check_purchase</code> — and on Ask or Block it
              stops and shows you why. Agents can make your rules stricter, never looser.
            </p>
            <Link href="/connect#mcp" className="btn btn-brand btn-lg mt-6">
              Connect Claude
            </Link>
          </div>
          <div className="min-w-0 space-y-3 text-sm" role="group" aria-label="A real Claude Code session with Guardrail">
            <p className="eyebrow text-[10px] text-ink-muted">
              Real tool result · ADT example · {ADT_CHECKED_ON}
            </p>
            <div className="ml-auto max-w-md rounded-2xl rounded-br-sm bg-white/10 px-4 py-2.5 text-ink-fg ring-1 ring-white/10">
              Buy me ADT&apos;s cheapest home security monitoring plan.
            </div>
            <div className="rounded-xl bg-black/30 px-4 py-3 font-mono text-[12px] text-ink-muted ring-1 ring-white/10">
              <span className="text-accent">●</span> guardrail · check_purchase(url: &quot;{R.url}&quot;, intent: &quot;
              {R.intent}&quot;)
            </div>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-paper px-4 py-3 font-mono text-[12px] leading-relaxed text-paper-fg">
              {MCP_RESULT.map((l, i) => (
                <span key={i} className={i === 0 ? "font-bold text-[#b42318]" : l.startsWith("STOP") ? "font-bold" : ""}>
                  {l}
                  {"\n"}
                </span>
              ))}
            </pre>
            <p className="text-ink-muted">→ Claude stops on Block and shows you the reasons.</p>
          </div>
        </div>
      </section>

      {/* Where it works */}
      <section aria-labelledby="where-title" className="py-20">
        <p className="eyebrow text-brand">Where it works</p>
        <h2 id="where-title" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          One set of rules, wherever you buy
        </h2>
        <ul className="mt-10 grid gap-4 md:grid-cols-3">
          {SURFACES.map((s) => (
            <li key={s.title} className="card card-lift flex flex-col p-6">
              <span className="eyebrow text-[10px] text-subtle">{s.tag}</span>
              <h3 className="mt-2 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{s.body}</p>
              <Link href={s.href} className="mt-5 text-sm font-medium text-brand hover:text-brand-strong">
                {s.cta} →
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Honest limits */}
      <section aria-labelledby="limits-title" className="border-t border-line py-20">
        <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
          <div>
            <p className="eyebrow text-ask">The honest part</p>
            <h2 id="limits-title" className="mt-2 text-3xl font-bold tracking-tight">
              What Guardrail can&apos;t do
            </h2>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {LIMITS.map((l) => (
              <li key={l} className="rounded-2xl border border-dashed border-line-strong p-5 text-sm leading-relaxed text-muted">
                {l}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Closing action */}
      <section
        aria-labelledby="close-title"
        className="relative overflow-hidden rounded-3xl border border-line bg-surface px-6 py-14 text-center shadow-lift sm:px-12"
      >
        <div className="pointer-events-none absolute -right-6 -top-4 opacity-20 sm:right-8 sm:top-8" aria-hidden="true">
          <Stamp verdict="BLOCK" size="lg" />
        </div>
        <h2 id="close-title" className="mx-auto max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-5xl">
          Set your rules once. Check before anyone pays.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-muted">
          Spending limit, subscriptions, commitment length, fees, trials — Guardrail checks every page
          you or a connected agent bring to it against them. It can&apos;t see purchases that skip it.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/rules" className="btn btn-brand btn-lg">
            Set your rules
          </Link>
          <a href="#check" className="btn btn-secondary btn-lg">
            Check a page now
          </a>
        </div>
      </section>
    </div>
  );
}
