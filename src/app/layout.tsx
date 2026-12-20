import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guardrail — your money rules, enforced on any AI agent",
  description:
    "Before any purchase, an AI agent (MCP) or you (Chrome extension) ask Guardrail. It reads the real terms with evidence and answers ALLOW, ASK, or BLOCK.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
