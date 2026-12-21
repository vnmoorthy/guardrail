import Link from "next/link";
import { LogoMark } from "./Logo";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:grid-cols-[1.4fr_1fr] sm:px-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 font-semibold">
            <LogoMark className="h-5 w-5" />
            Guardrail
          </div>
          <p className="max-w-md text-muted">
            Guardrail checks what you or a connected agent bring to it; it can&apos;t see or stop
            purchases that never ask it. Guidance, not financial or legal advice. Guardrail reads pages with an AI model and can
            misread them — always check the merchant&apos;s own terms before you pay.
          </p>
          <p className="max-w-md text-subtle">
            Built with AI coding assistance during the Fireworks Ultra-fast Buildathon, starting
            December 20, 2026. Page terms are read by a Fireworks-hosted model; your rules are applied
            by plain code on your machine.
          </p>
        </div>
        <ul className="grid grid-cols-2 content-start gap-2 text-muted">
          <li><Link className="hover:text-fg" href="/">Check a page</Link></li>
          <li><Link className="hover:text-fg" href="/rules">Your rules</Link></li>
          <li><Link className="hover:text-fg" href="/activity">Activity</Link></li>
          <li><Link className="hover:text-fg" href="/connect">Connect agents</Link></li>
        </ul>
      </div>
    </footer>
  );
}
