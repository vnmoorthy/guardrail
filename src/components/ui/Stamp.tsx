import type { Decision as Verdict } from "@/lib/types";

const LABEL: Record<Verdict, string> = { ALLOW: "Allow", ASK: "Ask me", BLOCK: "Block" };
const CLASS: Record<Verdict, string> = { ALLOW: "stamp-allow", ASK: "stamp-ask", BLOCK: "stamp-block" };

/** Rotated ink stamp showing a verdict.. */
export function Stamp({
  verdict,
  size = "md",
  animate = false,
  className = "",
}: {
  verdict: Verdict;
  size?: "sm" | "md" | "lg";
  animate?: boolean;
  className?: string;
}) {
  const sz = size === "lg" ? "text-3xl sm:text-4xl" : size === "sm" ? "text-xs" : "text-lg";
  return (
    <span className={`stamp ${CLASS[verdict]} ${sz} ${animate ? "animate-stamp" : ""} ${className}`}>
      {LABEL[verdict]}
    </span>
  );
}

export const VERDICT_LABEL = LABEL;
