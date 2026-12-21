import * as cheerio from "cheerio";
import http from "http";
import https from "https";
import type { LookupFunction } from "net";
import { isIP } from "net";
import { Readable } from "stream";
import zlib from "zlib";

import { GuardrailError } from "./errors";
import { assertPublicUrl } from "./netguard";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const FETCH_TIMEOUT_MS = 10_000;
/**
 * Download cap. Modern pricing pages ship megabytes of inline script and
 * JSON with little visible text (disneyplus.com/welcome is 2.7 MB), so the
 * cap is generous; scripts and styles are dropped before parsing.
 */
export const MAX_PAGE_BYTES = 8 * 1024 * 1024;

export const MAX_REDIRECTS = 5;

/**
 * Fetch a public page server-side with a browser-like User-Agent, a 10 s
 * timeout and an 8 MB cap. Redirects are followed by hand (max 5) so every
 * hop is re-checked by the SSRF guard: Guardrail never reaches localhost,
 * private networks or cloud metadata addresses. Throws GuardrailError
 * ("fetch_failed", HTTP 424) with a message a person can act on.
 */
export async function fetchPage(
  rawUrl: string,
  opts: {
    resolve?: (host: string) => Promise<string[]>;
    fetch?: PinnedFetch;
    /** Filled with every URL requested, in order (the link, then each redirect); the last is the final page. */
    hops?: string[];
  } = {}
): Promise<string> {
  const doFetch = opts.fetch ?? pinnedFetch;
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
    opts.hops?.push(url.toString());
    const addresses = await assertPublicUrl(url, opts.resolve);
    const host = url.hostname;
    try {
      res = await doFetch(url, addresses, {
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

export type PinnedFetch = (
  url: URL,
  addresses: string[],
  init: { headers: Record<string, string>; redirect: "manual"; signal: AbortSignal }
) => Promise<Response>;

const NULL_BODY = new Set([101, 204, 205, 304]);

/**
 * GET a URL, connecting only to `addresses` (already checked by the SSRF
 * guard) instead of resolving the host name again, which would let a
 * DNS-rebinding name swap in a private address between check and connect.
 * TLS still verifies the certificate for the URL's host name. Never follows
 * redirects; fetchPage re-checks each hop.
 */
export const pinnedFetch: PinnedFetch = (url, addresses, init) =>
  new Promise<Response>((resolve, reject) => {
    const lookup: LookupFunction = (_host, options, cb) => {
      const all = addresses.map((address) => ({ address, family: isIP(address) }));
      if (options.all) (cb as (e: null, a: typeof all) => void)(null, all);
      else cb(null, all[0].address, all[0].family);
    };
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        headers: { ...init.headers, "accept-encoding": "gzip, deflate, br" },
        lookup,
        signal: init.signal,
      },
      (msg) => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(msg.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        }
        const status = msg.statusCode ?? 502;
        if (NULL_BODY.has(status)) {
          msg.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }
        const encoding = (msg.headers["content-encoding"] ?? "").toLowerCase();
        const decoded =
          encoding === "gzip" || encoding === "x-gzip"
            ? msg.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? msg.pipe(zlib.createInflate())
              : encoding === "br"
                ? msg.pipe(zlib.createBrotliDecompress())
                : msg;
        if (decoded !== msg) msg.on("error", (e) => decoded.destroy(e));
        headers.delete("content-encoding");
        headers.delete("content-length");
        resolve(
          new Response(Readable.toWeb(decoded as Readable) as ReadableStream<Uint8Array>, {
            status: status < 200 || status > 599 ? 502 : status,
            headers,
          })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });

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

/** Elements whose content is never visible text; removed before parsing so huge inline bundles cost nothing. */
const INVISIBLE_BLOCKS = /<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/** Elements that start a new line of text when rendered. Inline elements (b, a, span…) do not. */
const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "br", "dd", "details", "dialog", "div", "dl", "dt",
  "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
  "hr", "li", "main", "nav", "ol", "option", "p", "pre", "section", "summary", "table", "tbody",
  "td", "tfoot", "th", "thead", "tr", "ul", "button", "label", "select", "textarea",
]);

/**
 * Turn raw HTML into readable text: drop scripts, styles, nav chrome and
 * boilerplate, keep the content a human reads on a pricing/checkout page
 * (including button labels and list items, where add-ons and fees hide).
 * Text is emitted in true document order, so inline markup never moves
 * words ("a <b>14-day guarantee</b> (except cash)" stays in that order) and
 * quotes copied from the result are verbatim.
 */
export function htmlToReadableText(html: string): string {
  const $ = cheerio.load(html.replace(INVISIBLE_BLOCKS, " "));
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
  const root = ($("main").length ? $("main") : $("body")).get();
  const out: string[] = [];
  type Node = { type: string; data?: string; name?: string; children?: Node[] };
  const walk = (node: Node) => {
    if (node.type === "text") {
      out.push(node.data ?? "");
      return;
    }
    if (node.type !== "tag" && node.type !== "root") return;
    const block = node.name ? BLOCK_TAGS.has(node.name.toLowerCase()) : false;
    if (block) out.push("\n");
    for (const child of node.children ?? []) walk(child);
    if (block) out.push("\n");
  };
  for (const el of (root.length ? root : $.root().get()) as unknown as Node[]) walk(el);
  return out
    .join("")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t\r\f\v\u00a0]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .trim();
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
