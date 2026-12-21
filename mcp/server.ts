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
import { mergeStoreListValue, normaliseStore, precheck } from "../src/lib/controls";
import { formatResult, money } from "../src/lib/mcp-format";
import { ensureEnv } from "../src/lib/env";
import { RULE_NAMES, loadRules, mutateRules, readLog, updateRule } from "../src/lib/store";
import type { CheckRequest, CheckResult } from "../src/lib/types";
import { GUARDRAIL_VERSION } from "../src/lib/version";

// Share rules.json, data/ and .env.local with the web app, whatever working
// directory the agent launches us from. (Store paths are resolved lazily.)
process.env.GUARDRAIL_HOME ??= path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
ensureEnv();

const server = new McpServer({ name: "guardrail", version: GUARDRAIL_VERSION });

/** Every agent check: paused agents and blocked stores stop before any page fetch or model call. */
async function agentCheck(req: CheckRequest): Promise<CheckResult> {
  return (await precheck(req, { source: "mcp" })) ?? (await runCheck(req, { source: "mcp" }));
}

const STOP_INSTRUCTION =
  "Call this BEFORE completing any purchase, subscription or booking. " +
  "If the decision is ASK or BLOCK, stop and show the user the reasons — do not proceed.";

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
        .describe(
          "Visible text of the page, only if the URL can't be fetched. Guardrail always reads the URL itself when given; text you supply can't be verified, so it never gets ALLOW."
        ),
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
      const result = await agentCheck({ url, pageText: page_text, intent, max_price_usd });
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
      urls.map((url) => agentCheck({ url, intent }))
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
      "max_added_fees_percent (0–100), require_trial_reminder (boolean), " +
      "monthly_total_usd (number: cap on this month's purchases the user confirmed; set or lower only), " +
      "blocked_stores (array of domains to add to the list), trusted_stores (array: the domains to keep; the rest are removed), " +
      "agent_purchases_paused (true only: agents can pause, never resume).",
    inputSchema: {
      name: z.enum(RULE_NAMES as [string, ...string[]]).describe("Rule name"),
      value: z
        .union([z.number(), z.string(), z.boolean(), z.array(z.string()).max(100), z.null()])
        .describe("New value for the rule"),
    },
  },
  async ({ name, value }) => {
    try {
      // blocked_stores: the given domains are added to the list. trusted_stores:
      // the list becomes the given domains (agents may only remove).
      const v =
        (name === "blocked_stores" || name === "trusted_stores") && Array.isArray(value)
          ? mergeStoreListValue(name, (await loadRules())[name], value)
          : value;
      const rules = await updateRule(name, v, { stricterOnly: true });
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
  "pause_agent_purchases",
  {
    title: "Pause all agent purchases",
    description:
      "Turns on the user's pause: while it is on, every check_purchase and compare_options answer is BLOCK. " +
      "Use it when the user asks you to stop buying. Agents can pause but never resume; only the user can turn " +
      "agent buying back on, on the Rules page.",
    inputSchema: {},
  },
  async () => {
    try {
      await mutateRules((r) => ({ ...r, agent_purchases_paused: true }));
      return {
        content: [
          {
            type: "text",
            text: "Agent purchases are paused. Every purchase check now returns BLOCK until the user turns agent buying back on in Guardrail.",
          },
        ],
      };
    } catch (err) {
      return failure(err);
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
                e.purchased_at ? `user confirmed buying ${e.purchased_at}` : "",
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
