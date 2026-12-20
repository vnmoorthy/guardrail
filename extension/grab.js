// Reads what a shopper sees on the page: the visible text plus the options
// that are already chosen (checked boxes, radios, selected dropdown values),
// because pre-ticked add-ons are one of the catches Guardrail looks for.
//
// Loaded as a content script and by the popup. The popup injects
// `guardrailGrabPage` with chrome.scripting.executeScript, which serialises the
// function, so it must stay self-contained (no outside references).

/* exported guardrailGrabPage */
function guardrailGrabPage() {
  const MAX_TEXT = 150000;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

  const labelFor = (input) => {
    const text =
      (input.labels && input.labels[0] && input.labels[0].innerText) ||
      (input.closest("label") && input.closest("label").innerText) ||
      input.getAttribute("aria-label") ||
      (input.getAttribute("aria-labelledby") &&
        document.getElementById(input.getAttribute("aria-labelledby").split(" ")[0])?.innerText) ||
      input.title ||
      input.name ||
      "";
    return clean(text).slice(0, 160);
  };

  const isVisible = (node) => {
    const el = node.type === "checkbox" || node.type === "radio" ? node.closest("label") || node : node;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0 && !node.labels?.length) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };

  const checked = [];
  for (const box of document.querySelectorAll('input[type="checkbox"]:checked')) {
    const label = labelFor(box);
    if (label && isVisible(box)) checked.push(label);
  }
  for (const radio of document.querySelectorAll('input[type="radio"]:checked')) {
    const label = labelFor(radio);
    if (label && isVisible(radio)) checked.push(label);
  }
  for (const [i, el] of [...document.querySelectorAll('[role="checkbox"][aria-checked="true"], [role="switch"][aria-checked="true"]')].entries()) {
    if (i > 50) break;
    const label = clean(el.getAttribute("aria-label") || el.innerText).slice(0, 160);
    if (label) checked.push(label);
  }

  const selected = [];
  for (const select of document.querySelectorAll("select")) {
    const opt = select.selectedOptions && select.selectedOptions[0];
    if (!opt || !isVisible(select)) continue;
    const name = labelFor(select);
    const value = clean(opt.textContent).slice(0, 120);
    if (value) selected.push(name ? `${name}: ${value}` : value);
  }

  const unique = (list) => [...new Set(list)].slice(0, 40);
  const notes = [];
  if (checked.length) {
    notes.push(`Options already checked/selected on this page: ${unique(checked).join(" | ")}`);
  }
  if (selected.length) {
    notes.push(`Dropdown choices currently selected: ${unique(selected).join(" | ")}`);
  }

  let text = (document.body && document.body.innerText) || "";
  text = text.replace(/[ \t\f\v\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  const truncated = text.length > MAX_TEXT;
  if (truncated) text = text.slice(0, MAX_TEXT);

  const pageText = [text, ...notes].filter(Boolean).join("\n\n");
  return {
    pageText,
    url: location.href,
    title: document.title || "",
    checkedCount: checked.length,
    truncated,
  };
}
