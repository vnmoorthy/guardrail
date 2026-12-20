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
