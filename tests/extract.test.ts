import { describe, expect, it } from "vitest";
import { htmlToReadableText, trimForLlm } from "../src/lib/extract";

describe("htmlToReadableText", () => {
  it("keeps visible content and drops scripts, nav and hidden chrome", () => {
    const html = `<html><body><nav>Home Products</nav><script>var x=1</script>
      <main><h1>Pro plan</h1><p>$9.99/mo, billed annually.</p><div aria-hidden="true">menu</div>
      <label><input type="checkbox" checked> Add protection +$2</label></main><footer>© 2026</footer></body></html>`;
    const text = htmlToReadableText(html);
    expect(text).toBe("Pro plan $9.99/mo, billed annually. Add protection +$2");
  });
});

describe("trimForLlm", () => {
  it("leaves short pages alone", () => {
    expect(trimForLlm("Plan $5/mo.")).toEqual({ text: "Plan $5/mo.", trimmed: false });
  });
  it("fits long pages into the budget and keeps the pricing sentences", () => {
    const filler = Array.from({ length: 3000 }, (_, i) => `Lorem ipsum dolor sit amet number ${i}.`).join(" ");
    const page = `Welcome to Acme. ${filler} Annual plan, billed monthly at $22.99/mo. Early termination fee applies if you cancel. ${filler}`;
    const { text, trimmed } = trimForLlm(page, 4_000);
    expect(trimmed).toBe(true);
    expect(text.length).toBeLessThanOrEqual(4_000 + 200);
    expect(text).toContain("Annual plan, billed monthly at $22.99/mo.");
    expect(text).toContain("Early termination fee applies if you cancel.");
  });
});

describe("htmlToReadableText keeps fine print", () => {
  it("keeps footers and asides inside main/article but drops the site footer", () => {
    const html = `<body><header>Site menu</header><main><h1>Plans</h1><p>$22.99/mo</p>
      <aside>Annual plan; early termination fee applies.</aside>
      <footer>*Renews automatically at $29.99/mo.</footer></main><footer>© Acme 2026 Privacy</footer></body>`;
    const text = htmlToReadableText(html);
    expect(text).toContain("early termination fee applies");
    expect(text).toContain("*Renews automatically at $29.99/mo.");
    expect(text).not.toContain("Privacy");
    expect(text).not.toContain("Site menu");
  });
  it("keeps aria-hidden text only when it carries terms", () => {
    const html = `<main><p>Plan $9</p><div aria-hidden="true">Open menu</div>
      <div aria-hidden="true">Cancel anytime. Billed monthly at $9.</div></main>`;
    const text = htmlToReadableText(html);
    expect(text).toContain("Billed monthly at $9.");
    expect(text).not.toContain("Open menu");
  });
});

describe("htmlToReadableText keeps document order (regression)", () => {
  it("does not move inline text out of place", () => {
    const text = htmlToReadableText("<p>We offer a <b>14-day guarantee</b> (except cash)</p>");
    expect(text).toBe("We offer a 14-day guarantee (except cash)");
  });
  it("keeps nested inline runs and separates blocks", () => {
    const html = `<main><div><span>Pro</span><p>Only <a href="#">$<b>19</b>/mo</a>, billed annually.</p></div><li>Cancel <i>anytime</i>.</li></main>`;
    expect(htmlToReadableText(html)).toBe("Pro Only $19/mo, billed annually. Cancel anytime.");
  });
  it("drops megabytes of inline script before parsing", () => {
    const big = "<script>" + "x".repeat(3_000_000) + "</script>";
    const html = `<html><head>${big}<style>.a{}</style></head><body><main><p>Plan $7.99/month</p></main>${big}</body></html>`;
    expect(htmlToReadableText(html)).toBe("Plan $7.99/month");
  });
});

describe("download cap", () => {
  it("is about 8 MB so script-heavy pages are not refused", async () => {
    const { MAX_PAGE_BYTES } = await import("../src/lib/extract");
    expect(MAX_PAGE_BYTES).toBe(8 * 1024 * 1024);
  });
});
