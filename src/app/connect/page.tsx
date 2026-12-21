import path from "path";
import type { Metadata } from "next";
import { ConnectGuide } from "@/components/ConnectGuide";

export const metadata: Metadata = { title: "Connect" };
export const dynamic = "force-dynamic";

export default function ConnectPage() {
  const root = process.cwd();
  const tsx = path.join(root, "node_modules", ".bin", "tsx");
  const server = path.join(root, "mcp", "server.ts");
  const q = (s: string) => (/\s/.test(s) ? `"${s}"` : s);
  const claudeCode = `claude mcp add guardrail -- ${q(tsx)} ${q(server)}`;
  const desktop = JSON.stringify({ mcpServers: { guardrail: { command: tsx, args: [server] } } }, null, 2);
  const extensionDir = path.join(root, "extension");

  return (
    <div className="mx-auto max-w-6xl px-4 pb-12 pt-12 sm:px-6">
      <p className="eyebrow text-brand">Four steps, about two minutes</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">Connect your agents</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted text-pretty">
        Guardrail runs on this computer. Point Claude and Chrome at it, and every purchase they check uses
        your rules and lands in your activity log.
      </p>
      <ConnectGuide claudeCode={claudeCode} desktopConfig={desktop} extensionDir={extensionDir} />
    </div>
  );
}
