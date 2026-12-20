// Guardrail content script. Runs only on URLs that look like checkout /
// pricing / subscribe pages (see manifest), and shows a small "check before you
// pay" pill when the page also has prices and purchase words. It reads nothing
// and sends nothing until the user clicks the pill or the toolbar icon.
/* global guardrailGrabPage */

(() => {
  if (window.top !== window || window.__guardrailPill) return;
  window.__guardrailPill = true;

  // The popup asks for the page text through here when it was opened from the
  // pill (activeTab isn't granted in that case).
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "guardrail:grab") {
      try {
        sendResponse(guardrailGrabPage());
      } catch (err) {
        sendResponse({ error: String(err) });
      }
    }
    return false;
  });

  const PRICE = /(?:[$€£¥₹]\s?\d|\d(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|usd|eur|gbp)\b)/;
  const BUY_WORDS =
    /\b(checkout|check out|place (?:your )?order|subscribe|subscription|free trial|start (?:your )?trial|billed|per month|\/mo\b|\/month|per year|\/yr|annual(?:ly)? plan|buy now|add to cart|order summary|payment|renews?|cancel anytime)\b/i;

  function looksLikePurchasePage() {
    const text = (document.body && document.body.innerText) || "";
    if (text.length < 80) return false;
    const sample = text.length > 60000 ? text.slice(0, 60000) : text;
    return PRICE.test(sample) && BUY_WORDS.test(sample);
  }

  let host = null;
  let dismissed = false;

  function removePill() {
    host?.remove();
    host = null;
  }

  function showPill() {
    if (host || dismissed) return;
    host = document.createElement("guardrail-pill");
    host.style.cssText = "all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147483646;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap { display: flex; align-items: center; gap: 2px; font: 600 12.5px/1 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          background: #ffffff; color: #17171a; border: 1px solid #e4e4df; border-radius: 999px;
          box-shadow: 0 1px 2px rgb(23 23 26 / .06), 0 10px 28px -10px rgb(23 23 26 / .28);
          padding: 3px; animation: in .25s ease-out; }
        @media (prefers-color-scheme: dark) {
          .wrap { background: #131316; color: #f3f3f4; border-color: #34343a; box-shadow: 0 12px 32px -12px rgb(0 0 0 / .8); }
          .x { color: #a0a0a8; } .x:hover { background: #1a1a1e; color: #f3f3f4; }
          .go:hover { background: #1a1a1e; }
          .hint { color: #a0a0a8; }
        }
        button { all: unset; cursor: pointer; border-radius: 999px; }
        button:focus-visible { outline: 2px solid #0b7a5f; outline-offset: 2px; }
        .go { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px; }
        .go:hover { background: #f1f1ee; }
        .logo { width: 20px; height: 20px; border-radius: 6px; background: #0b7a5f; display: grid; place-items: center; }
        .logo svg { width: 13px; height: 13px; }
        .hint { font-weight: 500; color: #64646b; }
        .x { width: 22px; height: 22px; display: grid; place-items: center; color: #8b8b92; font-size: 15px; }
        .x:hover { background: #f1f1ee; color: #17171a; }
        @keyframes in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) { .wrap { animation: none; } }
      </style>
      <div class="wrap" role="region" aria-label="Guardrail">
        <button class="go" type="button" title="Check this page's fine print against your money rules">
          <span class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg></span>
          <span class="label">Guardrail: check before you pay</span>
        </button>
        <button class="x" type="button" aria-label="Hide Guardrail on this page" title="Hide on this page">×</button>
      </div>`;
    const go = root.querySelector(".go");
    const label = root.querySelector(".label");
    go.addEventListener("click", async () => {
      label.textContent = "Opening Guardrail…";
      try {
        const res = await chrome.runtime.sendMessage({ type: "guardrail:open-check" });
        if (res && res.opened) {
          label.textContent = "Guardrail: check before you pay";
        } else {
          label.innerHTML = 'Click the Guardrail icon <span class="hint">in your toolbar ↗</span>';
        }
      } catch {
        // Extension was reloaded or removed; this pill is stale.
        removePill();
      }
    });
    root.querySelector(".x").addEventListener("click", () => {
      dismissed = true;
      removePill();
    });
    document.documentElement.append(host);
  }

  async function evaluate() {
    let showPillSetting = true;
    try {
      ({ showPill: showPillSetting } = await chrome.storage.sync.get({ showPill: true }));
    } catch {
      return;
    }
    if (showPillSetting && looksLikePurchasePage()) showPill();
    else if (!showPillSetting) removePill();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.showPill) {
      if (changes.showPill.newValue === false) removePill();
      else evaluate();
    }
  });

  evaluate();
  // Single-page checkouts often render prices late.
  setTimeout(evaluate, 2500);
  setTimeout(evaluate, 7000);
})();
