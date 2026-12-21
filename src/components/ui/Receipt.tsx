/** Paper receipt slip with a torn bottom edge: the Guardrail motif. */
export function Receipt({
  children,
  className = "",
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`receipt ${className}`} {...rest}>
      {children}
    </div>
  );
}

/** One label / amount line on a receipt. */
export function ReceiptLine({
  label,
  value,
  strong = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "font-bold" : ""}`}>
      <span className="min-w-0">{label}</span>
      <span className="num shrink-0">{value}</span>
    </div>
  );
}
