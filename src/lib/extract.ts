import * as cheerio from "cheerio";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 GuardrailBot/1.0";

/** Fetch a public page server-side. Throws on non-2xx. */
export async function fetchPage(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  return res.text();
}

/**
 * Turn raw HTML into readable text: drop scripts, styles, nav chrome and
 * boilerplate, keep the content a human reads on a pricing/checkout page
 * (including button labels and list items, where add-ons and fees hide).
 */
export function htmlToReadableText(html: string): string {
  const $ = cheerio.load(html);
  $(
    "script, style, noscript, svg, iframe, template, nav, header, footer, aside, form input[type=hidden]"
  ).remove();
  // aria-hidden chrome (cookie banners, menus)
  $("[aria-hidden='true']").remove();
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
  return text.slice(0, 20_000);
}
