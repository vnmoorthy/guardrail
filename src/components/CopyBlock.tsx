"use client";

import { useState } from "react";
import { useToast } from "./Toast";

export function CopyBlock({ label, code, wrap }: { label: string; code: string; wrap?: boolean }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast(`${label} copied`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("Couldn't copy — select the text and copy it instead", "error");
    }
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="text-xs font-medium text-muted">{label}</span>
        <button type="button" onClick={copy} className="btn btn-ghost h-7 px-2 text-xs" aria-label={`Copy ${label}`}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <pre className={`overflow-x-auto px-3 py-3 font-mono text-[13px] leading-relaxed ${wrap ? "whitespace-pre-wrap break-words" : ""}`}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
