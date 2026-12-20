#!/usr/bin/env node
/**
 * Guardrail MCP server (stdio).
 *
 * Exposes the Guardrail policy engine to AI agents (Claude Code, Claude
 * Desktop). Agents call check_purchase before completing any purchase;
 * Guardrail answers ALLOW / ASK ME / BLOCK with evidence-backed reasons.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { runCheck } from "../src/lib/check";
import { ensureEnv } from "../src/lib/env";
import {
  loadRules,
  readPurchaseLog,
  updateRule,
} from "../src/lib/store";
import type { CheckResult } from "../src/lib/types";

ensureEnv();

const server = new McpServer({
  name: "guardrail",
  version: "0.1.0",
});

function formatResult(r: CheckResult): string {
  const verdict =
    r.decision === "ASK" ? "ASK ME" : r.decision;
  const lines: string[] = [
    `DECISION: ${verdict} (${r.latency_ms} ms)`,
    "",
    ...r.reasons.map((reason) => {
      const tag =
        reason.severity === "block"
          ? "[BLOCK]"
          : reason.severity === "ask"
            ? "[ASK]"
            : "[INFO]";
      const evidence = reason.evidence ? `\n    evidence: "${reason.evidence}"` : "";
      return `${tag} ${reason.message}${evidence}`;
    }),
  ];
  if (r.decision === "ALLOW") {
    lines.push("", "Cleared under the user's rules.");
  } else {
    lines.push(
      "",
      "STOP: do not complete this purchase. Show the user the reasons above and let them decide."
    );
  }
  if (r.trial_days) {
    lines.push(
      "",
      `NOTE: free trial — set a reminder ${Math.max(1, r.trial_days - 2)} days before it converts to paid.`
    );
  }
  return lines.join("\n");
}

server.registerTool(
  "check_purchase",
  {
    title: "Check a purchase against the user's money rules",
    description:
      "Call this BEFORE completing any purchase, subscription or booking on the user's behalf. " +
      "Give it the checkout/pricing page URL. Guardrail reads the real terms (price, trial, commitment, " +
      "early-termination fee, add-on fees) with verbatim evidence, compares them to the user's rules, " +
      "and returns ALLOW / ASK ME / BLOCK with reasons. If the decision is ASK or BLOCK, stop and show " +
      "the user the reasons — do not proceed with the purchase.",
    inputSchema: {
      url: z.string().url().describe("URL of the checkout or pricing page"),
      intent: z
        .string()
        .optional()
        .describe("What the user asked for, e.g. 'buy the cheapest Photoshop plan'"),
      max_price_usd: z
        .number()
        .optional()
        .describe("Optional price cap for this one purchase"),
    },
  },
  async ({ url, intent, max_price_usd }) => {
    try {
      const result = await runCheck({ url, intent }, { max_price_usd });
      return { content: [{ type: "text", text: formatResult(result) }] };
    } catch (err) {
      return {
        content: [
          {
            type: "text",
            text: `Check failed: ${err instanceof Error ? err.message : String(err)}. Tell the user Guardrail could not read this page; do not proceed with the purchase.`,
          },
        ],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "get_rules",
  {
    title: "Get the user's money rules",
    description:
      "Returns the user's current Guardrail rules (budget, subscription policy, commitment limit, fee limits).",
    inputSchema: {},
  },
  async () => {
    const rules = await loadRules();
    return { content: [{ type: "text", text: JSON.stringify(rules, null, 2) }] };
  }
);

server.registerTool(
  "update_rule",
  {
    title: "Update one of the user's money rules",
    description:
      "Updates a single rule by name and saves it. Only do this when the user clearly asks. " +
      "Names: monthly_budget_usd (number), allow_subscriptions ('allow'|'ask'|'block'), " +
      "max_commitment_months (number), block_if_early_termination_fee (boolean), " +
      "max_added_fees_percent (number), require_trial_reminder (boolean).",
    inputSchema: {
      name: z.string().describe("Rule name, e.g. 'monthly_budget_usd'"),
      value: z
        .union([z.number(), z.string(), z.boolean()])
        .describe("New value for the rule"),
    },
  },
  async ({ name, value }) => {
    try {
      const rules = await updateRule(name, value);
      return {
        content: [
          { type: "text", text: `Updated ${name}. Rules now:\n${JSON.stringify(rules, null, 2)}` },
        ],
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
      "Returns the recent purchase checks (decision, price, url) — no page content is ever stored.",
    inputSchema: {},
  },
  async () => {
    const log = await readPurchaseLog();
    const text =
      log.length === 0
        ? "No purchases checked yet."
        : log
            .slice(-25)
            .map(
              (e) =>
                `${e.timestamp} ${e.decision} ${e.price_today !== null && e.price_today !== undefined ? `$${e.price_today}` : ""} ${e.url ?? ""}`
            )
            .join("\n");
    return { content: [{ type: "text", text }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Guardrail MCP server failed:", err);
  process.exit(1);
});
