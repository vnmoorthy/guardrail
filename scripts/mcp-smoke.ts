/**
 * npm run mcp:smoke — spawn the Guardrail MCP server over stdio exactly as
 * Claude Code would, list its tools and call the ones that need no network.
 * Calls check_purchase too when FIREWORKS_API_KEY is configured.
 */
import os from "os";
import path from "path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ensureEnv } from "../src/lib/env";
import { isKeyConfigured } from "../src/lib/llm";

const ROOT = process.cwd();
const EXPECTED_TOOLS = [
  "check_purchase",
  "compare_options",
  "get_rules",
  "update_rule",
  "purchase_log",
];

function textOf(result: unknown): string {
  const content = (result as { content?: { type: string; text?: string }[] }).content ?? [];
  return content.map((c) => c.text ?? "").join("\n");
}

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function main() {
  // Launch from the home directory, like an agent would, to prove the server
  // finds its own rules/log regardless of working directory.
  const transport = new StdioClientTransport({
    command: path.join(ROOT, "node_modules", ".bin", "tsx"),
    args: [path.join(ROOT, "mcp", "server.ts")],
    cwd: os.homedir(),
    stderr: "inherit",
  });
  const client = new Client({ name: "guardrail-smoke", version: "1.0.0" });
  await client.connect(transport);
  console.log("✓ connected to guardrail MCP server");

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  for (const t of EXPECTED_TOOLS) {
    if (!names.includes(t)) fail(`missing tool ${t} (got ${names.join(", ")})`);
  }
  const check = tools.find((t) => t.name === "check_purchase");
  if (!check?.description?.includes("BEFORE completing any purchase")) {
    fail("check_purchase description must tell agents to call it before purchasing");
  }
  console.log(`✓ tools: ${names.join(", ")}`);

  const rules = textOf(await client.callTool({ name: "get_rules", arguments: {} }));
  const parsed = JSON.parse(rules);
  if (typeof parsed.monthly_budget_usd !== "number") fail("get_rules returned no budget");
  console.log(`✓ get_rules: budget $${parsed.monthly_budget_usd}, subscriptions "${parsed.allow_subscriptions}"`);

  const bad = await client.callTool({
    name: "update_rule",
    arguments: { name: "monthly_budget_usd", value: -5 },
  });
  if (!bad.isError) fail("update_rule accepted a negative budget");
  console.log("✓ update_rule rejects invalid values");

  const looser = await client.callTool({
    name: "update_rule",
    arguments: { name: "monthly_budget_usd", value: parsed.monthly_budget_usd + 1000 },
  });
  if (!looser.isError) fail("update_rule let an agent raise the spending limit");
  const after = JSON.parse(textOf(await client.callTool({ name: "get_rules", arguments: {} })));
  if (after.monthly_budget_usd !== parsed.monthly_budget_usd) fail("the spending limit changed after a refused update");
  console.log("✓ update_rule refuses to loosen the user's rules");

  const log = textOf(await client.callTool({ name: "purchase_log", arguments: {} }));
  console.log(`✓ purchase_log: ${log.split("\n")[0]}`);

  ensureEnv();
  if (isKeyConfigured()) {
    const res = await client.callTool({
      name: "check_purchase",
      arguments: {
        page_text:
          "The Pragmatic Programmer, 20th Anniversary Edition. eBook $29.99. One-time purchase. DRM-free. Add to cart.",
        intent: "buy The Pragmatic Programmer ebook",
      },
    });
    const text = textOf(res);
    if (res.isError || !text.startsWith("DECISION:")) fail(`check_purchase failed: ${text}`);
    console.log(`✓ check_purchase: ${text.split("\n")[0]}`);

    // A real one-time purchase vs. a page with no price: the book should win.
    const book = "https://pragprog.com/titles/tpp20/the-pragmatic-programmer-20th-anniversary-edition/";
    const cmp = textOf(
      await client.callTool({
        name: "compare_options",
        arguments: { urls: [book, "https://example.com/"], intent: "buy The Pragmatic Programmer ebook" },
      })
    );
    const rec = cmp.split("\n").find((l) => l.startsWith("RECOMMENDATION:")) ?? "";
    if (!rec.includes(book)) fail(`compare_options did not recommend the passing option:\n${cmp}`);
    console.log(`✓ compare_options: ${rec}`);
  } else {
    console.log("• check_purchase skipped: FIREWORKS_API_KEY is not set in .env.local");
  }

  await client.close();
  console.log("MCP smoke test passed.");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
