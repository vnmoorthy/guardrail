/**
 * Sent on every response. Guardrail's pages have Reset / Approve buttons, so
 * no other site may frame them (clickjacking). A strict script CSP is not used
 * because the theme bootstrap is an inline script.
 */
export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
];
