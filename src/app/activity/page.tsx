import type { Metadata } from "next";
import { ActivityLog } from "@/components/ActivityLog";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-8 pt-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Activity</h1>
      <p className="mt-2 max-w-xl text-muted">
        Every check and every “approve anyway”, from this site, the Chrome extension and AI agents.
        Only the verdict is kept — never the page content.
      </p>
      <ActivityLog />
    </div>
  );
}
