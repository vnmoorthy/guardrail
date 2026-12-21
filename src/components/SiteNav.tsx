"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

const LINKS = [
  { href: "/", label: "Check" },
  { href: "/rules", label: "Rules" },
  { href: "/activity", label: "Activity" },
  { href: "/connect", label: "Connect" },
];

export function SiteNav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-bg/75 backdrop-blur-md">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <nav className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 max-[400px]:gap-1 max-[400px]:px-2 sm:px-6" aria-label="Main">
        <Link href="/" className="mr-2 flex shrink-0 items-center gap-2 rounded-md max-[400px]:mr-0 font-semibold tracking-tight">
          <LogoMark className="h-6 w-6" />
          <span className="max-[400px]:sr-only">Guardrail</span>
        </Link>
        <ul className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm transition-colors max-[400px]:px-1.5 max-[400px]:text-[13px] sm:px-3 ${
                    active ? "bg-surface font-semibold text-fg ring-1 ring-line shadow-[var(--card-hi)]" : "text-muted hover:text-fg"
                  }`}
                >
                  {l.label}
                </Link>
              </li>
            );
          })}
        </ul>
        <ThemeToggle />
      </nav>
    </header>
  );
}
