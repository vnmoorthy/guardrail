import Link from "next/link";
import { Checker } from "@/components/Checker";
import { loadExamples } from "@/lib/examples";

export const dynamic = "force-dynamic";

const STEPS = [
  {
    title: "Reads the real terms",
    body: "A fast Fireworks-hosted model pulls the price, trial, commitment, cancellation terms, added fees and pre-selected add-ons from the page — each with a quote from the page as evidence.",
  },
  {
    title: "Checks them against your rules",
    body: "Plain code, not the AI, compares those terms with the rules you set: spending limit, subscriptions, commitment length, fees, trials. Same terms, same answer, every time.",
  },
  {
    title: "Answers before money moves",
    body: "Allow, Ask me or Block, with the reasons and the quotes behind them. Quotes that can't be found on the page are flagged, never shown as evidence.",
  },
];

const SURFACES = [
  {
    title: "AI agents",
    body: "Claude Code, Claude Desktop and other MCP clients call check_purchase before buying and stop on Ask or Block.",
    href: "/connect#mcp",
    cta: "Connect an agent",
  },
  {
    title: "Chrome extension",
    body: "Check the page you're on — including checked boxes and selected options — with one click.",
    href: "/connect#extension",
    cta: "Install the extension",
  },
  {
    title: "Right here",
    body: "Paste a link or the page text. Every check from every surface lands in one activity log.",
    href: "/activity",
    cta: "Open activity",
  },
];

export default async function Home() {
  const examples = await loadExamples();
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <section className="grid gap-10 pb-16 pt-12 sm:pt-16 lg:grid-cols-[1fr_1.15fr] lg:gap-12">
        <div className="min-w-0 lg:sticky lg:top-20 lg:self-start lg:pt-6">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
            Checks before you — or your agent — pay
          </p>
          <h1 className="text-4xl font-bold leading-[1.05] tracking-tight text-balance sm:text-5xl">
            Your money rules, enforced on every AI agent.
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-muted text-pretty">
            Checkout pages hide the catch: trials that turn into charges, annual lock-ins billed
            monthly, fees added at the last step. Guardrail reads the page and answers{" "}
            <span className="font-semibold text-allow">Allow</span>,{" "}
            <span className="font-semibold text-ask">Ask me</span> or{" "}
            <span className="font-semibold text-block">Block</span> — with the quotes to prove it.
          </p>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Link href="/rules" className="font-medium text-brand hover:text-brand-strong">
              Set your rules →
            </Link>
            <Link href="/connect" className="font-medium text-muted hover:text-fg">
              Connect Claude or Chrome →
            </Link>
          </div>
        </div>
        <Checker
          examples={examples.map(({ id, title, intent, expected, sourceUrl, text }) => ({
            id,
            title,
            intent,
            expected,
            sourceUrl,
            text,
          }))}
        />
      </section>

      <section aria-labelledby="how-title" className="border-t border-line py-16">
        <h2 id="how-title" className="text-2xl font-semibold tracking-tight">
          How a check works
        </h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="space-y-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand">
                {i + 1}
              </span>
              <h3 className="font-semibold">{s.title}</h3>
              <p className="text-sm leading-relaxed text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="where-title" className="border-t border-line py-16">
        <h2 id="where-title" className="text-2xl font-semibold tracking-tight">
          One set of rules, wherever you buy
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-3">
          {SURFACES.map((s) => (
            <li key={s.title} className="card flex flex-col p-5">
              <h3 className="font-semibold">{s.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{s.body}</p>
              <Link href={s.href} className="mt-4 text-sm font-medium text-brand hover:text-brand-strong">
                {s.cta} →
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
