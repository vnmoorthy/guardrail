"use client";

import { DECISION_LABEL } from "@/lib/format";
import type { Decision, Rules } from "@/lib/types";
import { judge, SAVED_EXTRACTIONS, siteOf, topReason } from "./preview";

const STAMP: Record<Decision, string> = { ALLOW: "stamp-allow", ASK: "stamp-ask", BLOCK: "stamp-block" };

const checkedOn = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * How the three saved examples would fare under the rules being edited. Uses
 * the real rules engine on a recorded extraction of each page: no model call,
 * nothing saved.
 */
export function RulesPreview({ draft, saved, dirty }: { draft: Rules; saved: Rules | null; dirty: boolean }) {
  const rows = SAVED_EXTRACTIONS.map((s) => {
    const now = judge(s, draft);
    const before = saved ? judge(s, saved).decision : now.decision;
    return { s, now, before, top: topReason(now.reasons) };
  });
  const recorded = SAVED_EXTRACTIONS[0]?.checkedAt;

  return (
    <section aria-labelledby="preview-title" className="rounded-2xl border border-line bg-surface-2 p-5">
      <p className="eyebrow text-subtle">Preview</p>
      <h2 id="preview-title" className="mt-1 text-lg font-semibold">
        {dirty ? "With these changes" : "Under your saved rules"}
      </h2>
      <p className="mt-1 text-sm text-muted">
        The three example pages, judged by the same code that checks every purchase.
      </p>
      <p className="sr-only" aria-live="polite">
        {rows.map((r) => `${r.s.title}: ${DECISION_LABEL[r.now.decision]}`).join(". ")}
      </p>

      <ul className="mt-4 space-y-4" aria-label="Example verdicts">
        {rows.map(({ s, now, before, top }) => {
          const changed = dirty && before !== now.decision;
          return (
            <li key={s.id} className="receipt px-4 pt-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-sans text-[13px] font-semibold leading-snug">
                    {s.title}
                  </p>
                  <p className="muted truncate text-[11px]">{siteOf(s.sourceUrl) ?? "saved page"}</p>
                </div>
                <span
                  key={now.decision}
                  className={`stamp animate-stamp shrink-0 text-[11px] ${STAMP[now.decision]}`}
                  data-testid={`preview-${s.id}`}
                >
                  {DECISION_LABEL[now.decision]}
                </span>
              </div>
              <hr className="receipt-rule my-2.5" />
              <p className="text-[12px] leading-snug">
                {top ? top.message : "Nothing in your rules objects."}
              </p>
              {changed ? (
                <p className="muted mt-2 text-[11px]">
                  Saved rules: {DECISION_LABEL[before]} → now {DECISION_LABEL[now.decision]}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {recorded ? (
        <p className="mt-4 text-xs leading-relaxed text-subtle">
          Terms recorded from one real check of each saved page on {checkedOn(recorded)}. The preview reruns
          only the rules — no AI call, nothing saved.
        </p>
      ) : null}
    </section>
  );
}
