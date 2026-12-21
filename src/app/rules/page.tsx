import type { Metadata } from "next";
import { RulesForm } from "@/components/RulesForm";

export const metadata: Metadata = { title: "Your rules" };

export default function RulesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
      <p className="eyebrow text-brand">Your boundaries</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">Your money rules</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted text-pretty">
        Decide once what you&apos;re comfortable paying for. Every check — from this site, the Chrome
        extension or an AI agent — is held to these lines by plain code, so the same terms always get the
        same answer.
      </p>
      <RulesForm />
    </div>
  );
}
