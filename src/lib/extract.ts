import * as cheerio from "cheerio";

import { GuardrailError } from "./errors";
import { assertPublicUrl } from "./netguard";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;

export const MAX_REDIRECTS = 5;

/**
 * Fetch a public page server-side with a browser-like User-Agent, a 10 s
 * timeout and a 2 MB cap. Redirects are followed by hand (max 5) so every
 * hop is re-checked by the SSRF guard: Guardrail never reaches localhost,
 * private networks or cloud metadata addresses. Throws GuardrailError
 * ("fetch_failed", HTTP 424) with a message a person can act on.
 */
export async function fetchPage(
  rawUrl: string,
  opts: { resolve?: (host: string) => Promise<string[]> } = {}
): Promise<string> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new GuardrailError("bad_input", "That doesn't look like a valid URL.");
  }
  const firstHost = url.hostname;
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  let res: Response | undefined;
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(url, opts.resolve);
    const host = url.hostname;
    try {
      res = await fetch(url, {
        headers: {
          "user-agent": UA,
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
        redirect: "manual",
        signal,
      });
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new GuardrailError(
        "fetch_failed",
        timedOut
          ? `${firstHost} took longer than ${FETCH_TIMEOUT_MS / 1000} seconds to respond. Paste the page text instead.`
          : `Couldn't reach ${host}. Check the address, or paste the page text instead.`
      );
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => undefined);
      if (hop >= MAX_REDIRECTS) {
        throw new GuardrailError(
          "fetch_failed",
          `${firstHost} redirected too many times. Paste the page text instead.`
        );
      }
      try {
        url = new URL(location, url);
      } catch {
        throw new GuardrailError(
          "fetch_failed",
          `${host} redirected to an invalid address. Paste the page text instead.`
        );
      }
      continue;
    }
    break;
  }
  const host = url.hostname;

  if (!res.ok) {
    const blocked = res.status === 401 || res.status === 403 || res.status === 429;
    throw new GuardrailError(
      "fetch_failed",
      blocked
        ? `${host} refused automated access (HTTP ${res.status}). Paste the page text instead, or use the Chrome extension on the page.`
        : `${host} answered with HTTP ${res.status}. Paste the page text instead.`
    );
  }

  const type = res.headers.get("content-type") ?? "";
  if (type && !/text\/|html|xml/i.test(type)) {
    throw new GuardrailError(
      "fetch_failed",
      `${host} returned ${type.split(";")[0]}, not a web page. Paste the page text instead.`
    );
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_PAGE_BYTES) {
    throw new GuardrailError(
      "fetch_failed",
      `That page is larger than ${MAX_PAGE_BYTES / 1024 / 1024} MB. Paste the relevant part of the page instead.`
    );
  }
  return readCapped(res, host);
}

/** Read a response body, refusing anything beyond MAX_PAGE_BYTES. */
async function readCapped(res: Response, host: string): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw new GuardrailError(
          "fetch_failed",
          `That page is larger than ${MAX_PAGE_BYTES / 1024 / 1024} MB. Paste the relevant part of the page instead.`
        );
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof GuardrailError) throw err;
    throw new GuardrailError(
      "fetch_failed",
      `${host} stopped responding while the page was loading. Paste the page text instead.`
    );
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Turn raw HTML into readable text: drop scripts, styles, nav chrome and
 * boilerplate, keep the content a human reads on a pricing/checkout page
 * (including button labels and list items, where add-ons and fees hide).
 */
export function htmlToReadableText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, iframe, template, form input[type=hidden]").remove();
  // Site chrome (menus, global header/footer, sidebars) — but pricing pages
  // often put the fine print ("*early termination fee applies", renewal
  // terms) in a footer or aside inside the main content, so keep those.
  $("nav, header, footer, aside").each((_, el) => {
    const $el = $(el);
    if ($el.is("nav") || $el.parents("main, article").length === 0) $el.remove();
  });
  // aria-hidden chrome (cookie banners, menus), unless it carries terms
  // text, e.g. a collapsed "Terms" accordion.
  $("[aria-hidden='true']").each((_, el) => {
    const $el = $(el);
    if (!TERMS.test($el.text())) $el.remove();
  });
  const $main = $("main").length ? $("main") : $("body");
  const text = $main
    .find("*")
    .addBack()
    .contents()
    .map((_, el) => (el.type === "text" ? $(el).text() : ""))
    .get()
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text;
}

/** Words that mark price/terms fine print worth keeping even in hidden or footer text. */
const TERMS = /\$|€|£|\bfees?\b|cancel|renew|terminat|billed|trial|commitment|contract|refund/i;

const SIGNAL =
  /\$|€|£|usd|price|per month|\/mo|month|year|annual|trial|free|cancel|refund|renew|commit|contract|fee|charge|billed|billing|tax|shipping|subscription|plan|terminat|add-on|addon|included|checkout|total|due today/i;

/**
 * Fit long pages into the model's input budget without losing the terms that
 * matter. Splits the text into sentence-sized segments, keeps the opening of
 * the page, then the segments richest in pricing/terms vocabulary, and puts
 * them back in their original order so quotes stay verbatim.
 */
export function trimForLlm(
  text: string,
  maxChars = 24_000
): { text: string; trimmed: boolean } {
  if (text.length <= maxChars) return { text, trimmed: false };
  // Split after sentence punctuation followed by whitespace, so "$22.99" stays whole.
  const segments = text.split(/(?<=[.!?])\s+|\n+/).filter((seg) => seg.trim());
  const scored = segments.map((seg, i) => {
    const hits = seg.match(new RegExp(SIGNAL.source, "gi"))?.length ?? 0;
    // Prefer dense, mid-sized segments; always value the start of the page.
    const score = hits / Math.sqrt(Math.max(seg.length, 40)) + (i < 8 ? 1 : 0);
    return { seg, i, score };
  });
  const keep = new Set<number>();
  let used = 0;
  for (const s of [...scored].sort((a, b) => b.score - a.score)) {
    if (s.score <= 0) break;
    const len = Math.min(s.seg.length, 2_000);
    if (used + len > maxChars) continue;
    keep.add(s.i);
    used += len;
  }
  let out = "";
  let prev = -2;
  for (const s of scored) {
    if (!keep.has(s.i)) continue;
    out += (out ? (s.i === prev + 1 ? " " : " … ") : "") + s.seg.slice(0, 2_000).trim();
    prev = s.i;
  }
  return { text: out, trimmed: true };
}
