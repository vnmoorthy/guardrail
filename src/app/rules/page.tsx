import type { Metadata } from "next";
import { RulesForm } from "@/components/RulesForm";

export const metadata: Metadata = { title: "Your rules" };

export default function RulesPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-8 pt-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Your money rules</h1>
      <p className="mt-2 max-w-xl text-muted">
        Every check — from this site, the Chrome extension or an AI agent — is judged against these
        rules. They&apos;re applied by plain code, so the same terms always get the same answer.
      </p>
      <RulesForm />
    </div>
  );
}
