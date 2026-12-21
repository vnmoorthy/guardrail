/** Receipt-style slip for the 404 and error pages: a few ledger lines and a stamp. */
export function StatusSlip({
  lines,
  stamp,
  tone,
}: {
  lines: [string, string][];
  stamp: string;
  tone: "ask" | "block";
}) {
  return (
    <div className="relative mx-auto w-full max-w-[19rem] rotate-[-1.5deg]">
      <div className="receipt px-5 pt-5">
        <p className="text-center font-sans text-sm font-bold tracking-tight">GUARDRAIL CHECKPOINT</p>
        <p className="muted text-center text-[11px]">localhost · your computer</p>
        <hr className="receipt-rule my-3" />
        <dl className="space-y-1">
          {lines.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="muted">{k}</dt>
              <dd className="truncate text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <hr className="receipt-rule my-3" />
        <div className="flex justify-center pb-2 pt-1">
          <span className={`stamp animate-stamp text-2xl stamp-${tone}`}>{stamp}</span>
        </div>
      </div>
    </div>
  );
}
