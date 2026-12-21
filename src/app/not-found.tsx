import Link from "next/link";
import { StatusSlip } from "@/components/StatusSlip";

export default function NotFound() {
  return (
    <div className="mx-auto grid max-w-5xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 md:grid-cols-[1fr_19rem]">
      <div className="min-w-0">
        <p className="eyebrow text-block">Not on file</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-balance sm:text-5xl">This page doesn&apos;t exist</h1>
        <p className="mt-4 max-w-md text-lg text-muted text-pretty">
          The link may be old or mistyped. Nothing was checked and nothing was charged. Everything Guardrail does
          is a click away:
        </p>
        <div className="mt-7 flex flex-wrap gap-2">
          <Link href="/" className="btn btn-primary btn-lg">
            Check a page
          </Link>
          <Link href="/rules" className="btn btn-secondary btn-lg">
            Your rules
          </Link>
          <Link href="/activity" className="btn btn-secondary btn-lg">
            Activity
          </Link>
        </div>
      </div>
      <StatusSlip
        tone="block"
        stamp="404"
        lines={[
          ["Item", "this page"],
          ["Status", "not found"],
          ["Charged", "$0.00"],
        ]}
      />
    </div>
  );
}
