import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <p className="font-mono text-sm text-subtle">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="mt-3 text-muted">The link may be old or mistyped. Everything Guardrail does is a click away:</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" className="btn btn-primary">
          Check a page
        </Link>
        <Link href="/rules" className="btn btn-secondary">
          Your rules
        </Link>
        <Link href="/activity" className="btn btn-secondary">
          Activity
        </Link>
      </div>
    </div>
  );
}
