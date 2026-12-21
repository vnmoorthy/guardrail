import path from "path";
import type { Metadata } from "next";
import { CopyBlock } from "@/components/CopyBlock";
import { HealthStatus } from "@/components/HealthStatus";

export const metadata: Metadata = { title: "Connect" };
export const dynamic = "force-dynamic";

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 border-t border-line py-10">
      <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-2 max-w-2xl text-muted">{intro}</div>
      <div className="mt-6 space-y-4">{children}</div>
    </section>
  );
}

export default function ConnectPage() {
  const root = process.cwd();
  const tsx = path.join(root, "node_modules", ".bin", "tsx");
  const server = path.join(root, "mcp", "server.ts");
  const q = (s: string) => (/\s/.test(s) ? `"${s}"` : s);
  const claudeCode = `claude mcp add guardrail -- ${q(tsx)} ${q(server)}`;
  const desktop = JSON.stringify(
    { mcpServers: { guardrail: { command: tsx, args: [server] } } },
    null,
    2
  );
  const extensionDir = path.join(root, "extension");

  return (
    <div className="mx-auto max-w-3xl px-4 pb-8 pt-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Connect your agents</h1>
      <p className="mt-2 max-w-xl text-muted">
        Guardrail runs on this computer. Point Claude and Chrome at it, and every purchase they check
        uses your rules and lands in your activity log.
      </p>

      <div className="mt-8">
        <HealthStatus />
      </div>

      <div className="mt-10">
        <Section
          id="mcp"
          title="Claude Code"
          intro={
            <>
              Adds Guardrail as an MCP server with five tools: <code className="font-mono text-[13px]">check_purchase</code>,{" "}
              <code className="font-mono text-[13px]">compare_options</code>, <code className="font-mono text-[13px]">get_rules</code>,{" "}
              <code className="font-mono text-[13px]">update_rule</code> (which can only make your rules stricter) and{" "}
              <code className="font-mono text-[13px]">purchase_log</code>. The tool descriptions tell the agent to check
              before any purchase and to stop on Ask me or Block.
            </>
          }
        >
          <CopyBlock label="Terminal" code={claudeCode} />
          <p className="text-sm text-muted">
            Then try:{" "}
            <span className="text-fg">
              “Buy me ADT&apos;s cheapest home security monitoring plan. The plans page is
              https://www.adt.com/monitoring-plans-security-services”
            </span>{" "}
            The agent should call <code className="font-mono text-[13px]">check_purchase</code> and stop on Block. Run{" "}
            <code className="font-mono text-[13px]">claude mcp list</code> to confirm it&apos;s connected.
          </p>
        </Section>

        <Section
          id="desktop"
          title="Claude Desktop"
          intro={
            <>
              Open Claude Desktop → Settings → Developer → Edit Config, add this to{" "}
              <code className="font-mono text-[13px]">claude_desktop_config.json</code> (merge it into any existing{" "}
              <code className="font-mono text-[13px]">mcpServers</code>), and restart Claude Desktop.
            </>
          }
        >
          <CopyBlock label="claude_desktop_config.json" code={desktop} />
        </Section>

        <Section
          id="extension"
          title="Chrome extension"
          intro="Checks the page you're looking at — including what you've ticked or selected — without leaving it."
        >
          <ol className="list-decimal space-y-2.5 pl-5 text-[15px] marker:text-subtle">
            <li>
              Open <code className="font-mono text-[13px]">chrome://extensions</code> and turn on{" "}
              <span className="font-medium">Developer mode</span> (top right).
            </li>
            <li>
              Click <span className="font-medium">Load unpacked</span> and choose this folder:
            </li>
          </ol>
          <CopyBlock label="Extension folder" code={extensionDir} />
          <ol start={3} className="list-decimal space-y-2.5 pl-5 text-[15px] marker:text-subtle">
            <li>Pin Guardrail from the puzzle-piece menu so it&apos;s one click away.</li>
            <li>
              On any checkout or pricing page, open Guardrail and choose{" "}
              <span className="font-medium">Check this page</span>. Keep this app running — the extension talks to it
              at <code className="font-mono text-[13px]">http://localhost:3000</code>.
            </li>
          </ol>
        </Section>
      </div>
    </div>
  );
}
