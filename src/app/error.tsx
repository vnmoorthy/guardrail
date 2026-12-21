"use client";

import Link from "next/link";
import { useEffect } from "react";
import { StatusSlip } from "@/components/StatusSlip";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";
  return (
    <div
      className="mx-auto grid max-w-5xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 md:grid-cols-[1fr_19rem]"
      role="alert"
    >
      <div className="min-w-0">
        <p className="eyebrow text-ask">Checkpoint paused</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-balance sm:text-5xl">Something went wrong</h1>
        <p className="mt-4 max-w-md text-lg text-muted text-pretty">
          This page hit an unexpected error. Your rules and activity log are safe — try again, or go back to the
          checker.
        </p>
        <div className="mt-7 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => retry()}>
            Try again
          </button>
          <Link href="/" className="btn btn-secondary btn-lg">
            Back to the checker
          </Link>
        </div>
      </div>
      <StatusSlip
        tone="ask"
        stamp="Error"
        lines={[
          ["Rules", "safe"],
          ["Activity log", "safe"],
          ...(digest ? ([["Ref", digest]] as [string, string][]) : []),
        ]}
      />
    </div>
  );
}
