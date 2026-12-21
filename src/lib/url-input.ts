/** Shown when a typed or posted address isn't a web address. */
export const BAD_URL_MESSAGE = "Enter a full web address, like https://example.com/pricing.";

/**
 * A typed address made into a full http(s) URL: "example.com/pricing" gets
 * "https://" in front. Null when it isn't a web address (spaces, no dot in
 * the host, another scheme). Where it may be fetched is still decided by
 * netguard; this only reads what was typed.
 */
export function normaliseUrlInput(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
  if (hasScheme && !/^https?:\/\//i.test(s)) {
    // "example.com:8080/x" reads as a scheme; anything else (ftp:, javascript:) is refused.
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+:\d+(?:[/?#]|$)/i.test(s)) return null;
  }
  const full = /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, "")}`;
  let u: URL;
  try {
    u = new URL(full);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname;
  // A host needs a dot ("example.com") unless it's an IP literal or localhost.
  if (!host || (!host.includes(".") && !host.startsWith("[") && host !== "localhost")) return null;
  return full;
}
