#!/usr/bin/env node
/**
 * Guardrail MCP server (stdio).
 *
 * Exposes the Guardrail policy engine to AI agents (Claude Code, Claude
 * Desktop). Agents call check_purchase before completing any purchase;
 * Guardrail answers ALLOW / ASK ME / BLOCK with evidence-backed reasons.
 */
import path from "path";
import { fileURLToPath } from "url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { runCheck } from "../src/lib/check";
import { formatAmount } from "../src/lib/rules-engine";
import { ensureEnv } from "../src/lib/env";
import { RULE_NAMES, loadRules, readLog, updateRule } from "../src/lib/store";
import type { CheckResult } from "../src/lib/types";
import { GUARDRAIL_VERSION } from "../src/lib/version";

// Share rules.json, data/ and .env.local with the web app, whatever working
// directory the agent launches us from. (Store paths are resolved lazily.)
process.env.GUARDRAIL_HOME ??= path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
ensureEnv();

const server = new McpServer({ name: "guardrail", version: GUARDRAIL_VERSION });

const STOP_INSTRUCTION =
  "Call this BEFORE completing any purchase, subscription or booking. " +
  "If the decision is ASK or BLOCK, stop and show the user the reasons — do not proceed.";

const money = (n: number | null, currency = "USD") => (n === null ? "—" : formatAmount(n, currency));

function formatResult(r: CheckResult): string {
  const verdict = r.decision === "ASK" ? "ASK ME" : r.decision;
  const c = r.costs;
  const lines: string[] = [
    `DECISION: ${verdict}${r.site ? ` — ${r.site}` : ""} (${r.latency_ms} ms, model ${r.model})`,
    `Costs: due today ${money(c.due_today, c.currency)} · recurring ${money(c.recurring, c.currency)}${c.billing_period ? ` ${c.billing_period}` : ""} · est. first year ${money(c.first_year_total, c.currency)}`,
    "",
    ...r.reasons.map((reason) => {
      const tag = `[${reason.severity.toUpperCase()}]`;
      const evidence = reason.evidence
        ? `\n    evidence: "${reason.evidence}"`
        : reason.evidence_unverified
          ? "\n    evidence: (the model's quote was not found on the page — treat with care)"
          : "";
      return `${tag} ${reason.message}${evidence}`;
    }),
  ];
  if (r.reasons.length === 0) lines.push("No catches found.");
  lines.push(
    "",
    r.decision === "ALLOW"
      ? "Cleared under the user's rules. You may proceed."
      : "STOP: do not complete this purchase. Show the user the reasons above and let them decide."
  );
  if (r.trial_days) {
    lines.push(
      "",
      `NOTE: ${r.trial_days}-day free trial — tell the user to set a reminder before it converts to paid (the Guardrail web app can download one as a calendar file).`
    );
  }
  return lines.join("\n");
}

function failure(err: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: `Check failed: ${err instanceof Error ? err.message : String(err)}\nGuardrail could not verify this purchase, so do not proceed. Tell the user why.`,
      },
    ],
    isError: true,
  };
}

server.registerTool(
  "check_purchase",
  {
    title: "Check a purchase against the user's money rules",
    description:
      `${STOP_INSTRUCTION} Give it the checkout or pricing page URL (or the visible page text if the page ` +
      "needs a login or JavaScript). Guardrail reads the real terms (price, trial, commitment, early-termination " +
      "fee, added fees, pre-ticked add-ons) with verbatim evidence, compares them to the user's rules, and returns " +
      "ALLOW / ASK ME / BLOCK with reasons and costs.",
    inputSchema: {
      url: z.string().url().optional().describe("URL of the checkout or pricing page"),
      page_text: z
        .string()
        .optional()
        .describe("Visible text of the page, if you already have it or the URL can't be fetched"),
      intent: z
        .string()
        .describe("What the user asked for, e.g. 'buy the cheapest Photoshop plan'"),
      max_price_usd: z
        .number()
        .positive()
        .optional()
        .describe("Optional price cap for this one purchase (charged today)"),
    },
  },
  async ({ url, page_text, intent, max_price_usd }) => {
    if (!url && !page_text) return failure(new Error("Provide url or page_text."));
    try {
      const result = await runCheck(
        { url, pageText: page_text, intent, max_price_usd },
        { source: "mcp" }
      );
      return { content: [{ type: "text", text: formatResult(result) }] };
    } catch (err) {
      return failure(err);
    }
  }
);

const RANK = { ALLOW: 0, ASK: 1, BLOCK: 2 } as const;

server.registerTool(
  "compare_options",
  {
    title: "Compare purchase options and recommend the best one",
    description:
      `${STOP_INSTRUCTION} Use this when there are several candidate plans or sellers (2–5 page URLs). ` +
      "Guardrail checks each one and recommends the cheapest option that passes the user's rules. " +
      "If no option is ALLOW, recommend nothing and ask the user.",
    inputSchema: {
      urls: z.array(z.string().url()).min(2).max(5).describe("Pricing/checkout page URLs to compare"),
      intent: z.string().describe("What the user asked for"),
    },
  },
  async ({ urls, intent }) => {
    const settled = await Promise.allSettled(
      urls.map((url) => runCheck({ url, intent }, { source: "mcp" }))
    );
    const ok: CheckResult[] = [];
    const lines: string[] = [];
    settled.forEach((s, i) => {
      if (s.status === "fulfilled") {
        ok.push(s.value);
      } else {
        const why = s.reason instanceof Error ? s.reason.message : String(s.reason);
        lines.push(`✗ ${urls[i]} — could not check: ${why}`);
      }
    });
    const cost = (r: CheckResult) => r.costs.first_year_total ?? r.costs.due_today ?? Infinity;
    ok.sort((a, b) => RANK[a.decision] - RANK[b.decision] || cost(a) - cost(b));
    for (const r of ok) {
      const top = r.reasons.find((x) => x.severity !== "info");
      lines.push(
        `${r.decision === "ASK" ? "ASK ME" : r.decision} — ${r.url} — est. first year ${money(r.costs.first_year_total, r.costs.currency)}${top ? ` — ${top.message}` : ""}`
      );
    }
    const best = ok.find((r) => r.decision === "ALLOW");
    lines.push(
      "",
      best
        ? `RECOMMENDATION: ${best.url} (the cheapest option that passes the user's rules).`
        : "RECOMMENDATION: none of these pass the user's rules. Stop and show the user the options above."
    );
    return { content: [{ type: "text", text: lines.join("\n") }] };
  }
);

server.registerTool(
  "get_rules",
  {
    title: "Get the user's money rules",
    description:
      "Returns the user's current Guardrail rules (spending limit per purchase — monthly_budget_usd, compared with a one-time price or a subscription's monthly cost; subscription policy, commitment limit, fee limits, trial reminders).",
    inputSchema: {},
  },
  async () => ({
    content: [{ type: "text", text: JSON.stringify(await loadRules(), null, 2) }],
  })
);

server.registerTool(
  "update_rule",
  {
    title: "Update one of the user's money rules",
    description:
      "Makes one of the user's rules stricter and saves it. Only do this when the user explicitly asks. " +
      "Agents can only tighten rules (lower limits, stricter subscription policy, turn protections on); a change that would " +
      "loosen a rule is refused — the user changes those on the Rules page. Names: monthly_budget_usd (number: spending limit per purchase, or per month for a subscription), allow_subscriptions ('allow'|'ask'|'block'), " +
      "max_commitment_months (integer), block_if_early_termination_fee (boolean), " +
      "max_added_fees_percent (0–100), require_trial_reminder (boolean).",
    inputSchema: {
      name: z.enum(RULE_NAMES as [string, ...string[]]).describe("Rule name"),
      value: z.union([z.number(), z.string(), z.boolean()]).describe("New value for the rule"),
    },
  },
  async ({ name, value }) => {
    try {
      const rules = await updateRule(name, value, { stricterOnly: true });
      return {
        content: [{ type: "text", text: `Updated ${name}. Rules now:\n${JSON.stringify(rules, null, 2)}` }],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text",
            text: `Could not update ${name}: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "purchase_log",
  {
    title: "Show recent Guardrail checks",
    description:
      "Returns the 25 most recent purchase checks and approvals from every surface (web, extension, agents). No page content is stored.",
    inputSchema: {},
  },
  async () => {
    const log = (await readLog()).slice(-25).reverse();
    const text =
      log.length === 0
        ? "No purchases checked yet."
        : log
            .map((e) =>
              [
                e.timestamp,
                e.kind === "override" ? `APPROVED ANYWAY (was ${e.decision})` : e.decision,
                e.source,
                e.site ?? "pasted text",
                e.price_today !== null ? money(e.price_today, e.currency ?? "USD") : "",
                e.intent ? `"${e.intent}"` : "",
              ]
                .filter(Boolean)
                .join(" · ")
            )
            .join("\n");
    return { content: [{ type: "text", text }] };
  }
);

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error("Guardrail MCP server failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
