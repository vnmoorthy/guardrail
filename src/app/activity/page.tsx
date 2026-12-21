import type { Metadata } from "next";
import { ActivityLog } from "@/components/ActivityLog";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-12 sm:px-6">
      <p className="eyebrow text-brand">Checkpoint log</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">Activity</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted text-pretty">
        Every check and every “approve anyway”, from this site, the Chrome extension and AI agents. Only
        the verdict is kept — never the page content.
      </p>
      <ActivityLog />
    </div>
  );
}
