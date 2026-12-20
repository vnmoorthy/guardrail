// Guardrail Chrome extension popup (Manifest V3).
// Sends the visible text + checked checkboxes of the active tab to the local
// Guardrail API and renders the verdict card with evidence.

const API = "http://localhost:3000/api/check";

const checkBtn = document.getElementById("check");
const resultEl = document.getElementById("result");
const intentEl = document.getElementById("intent");

/** Runs in the page: visible text plus labels of checked checkboxes. */
function grabPage() {
  const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
  const checked = [];
  for (const box of document.querySelectorAll('input[type="checkbox"]:checked')) {
    const label =
      box.labels?.[0]?.innerText ||
      box.closest("label")?.innerText ||
      box.getAttribute("aria-label") ||
      box.name ||
      "";
    const clean = label.replace(/\s+/g, " ").trim().slice(0, 120);
    if (clean) checked.push(clean);
  }
  const checkedNote = checked.length
    ? `\n\nChecked (pre-selected) checkboxes on this page: ${checked.join(" | ")}`
    : "";
  return {
    pageText: (text.slice(0, 18000) + checkedNote).trim(),
    url: location.href,
    checkedCount: checked.length,
  };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function render(data) {
  resultEl.replaceChildren();

  const label = data.decision === "ASK" ? "ASK ME" : data.decision;
  resultEl.appendChild(el("div", `verdict ${data.decision}`, label));
  resultEl.appendChild(
    el(
      "div",
      "meta",
      `${data.reasons.length} reason(s) · ${data.latency_ms} ms`
    )
  );

  for (const r of data.reasons) {
    const box = el("div", "reason");
    box.appendChild(el("span", `tag ${r.severity}`, r.severity));
    box.appendChild(document.createTextNode(r.message));
    if (r.evidence) {
      box.appendChild(el("blockquote", "", `\u201C${r.evidence}\u201D`));
    }
    resultEl.appendChild(box);
  }

  // Trial reminder: offer an .ics download for the trial end date.
  if (data.trial_days && data.trial_days > 0) {
    const btn = el("button", "remind", `Remind me ${Math.max(1, data.trial_days - 2)} days before the trial ends (.ics)`);
    btn.addEventListener("click", () => downloadTrialReminder(data));
    resultEl.appendChild(btn);
  }
}

function downloadTrialReminder(data) {
  const days = Number(data.trial_days) || 7;
  // Remind 2 days before the trial converts (at least 1 day out).
  const remind = new Date();
  remind.setDate(remind.getDate() + Math.max(1, days - 2));
  remind.setHours(9, 0, 0, 0);
  const end = new Date();
  end.setDate(end.getDate() + days);

  const fmt = (d) =>
    d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guardrail//Trial Reminder//EN",
    "BEGIN:VEVENT",
    `UID:guardrail-trial-${Date.now()}@guardrail.local`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(remind)}`,
    `DTEND:${fmt(new Date(remind.getTime() + 15 * 60 * 1000))}`,
    `SUMMARY:Free trial ends soon — cancel or pay`,
    `DESCRIPTION:Your ${days}-day free trial converts to paid on ${end.toDateString()}. ${data.url ? `Page: ${data.url}` : ""}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT0M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Free trial ending",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  chrome.downloads.download(
    { url, filename: "guardrail-trial-reminder.ics", saveAs: false },
    () => setTimeout(() => URL.revokeObjectURL(url), 5000)
  );
}

checkBtn.addEventListener("click", async () => {
  checkBtn.disabled = true;
  checkBtn.textContent = "Reading the fine print…";
  resultEl.replaceChildren();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("No active tab.");
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: grabPage,
    });
    const { pageText, url } = injection.result || {};
    if (!pageText) throw new Error("Could not read text from this page.");

    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url,
        pageText,
        intent: intentEl.value.trim() || undefined,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    render(json);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    resultEl.replaceChildren(
      el(
        "div",
        "err",
        msg.includes("Failed to fetch")
          ? "Can't reach Guardrail. Is the local server running? (npm run dev in guardrail/)"
          : msg
      )
    );
  } finally {
    checkBtn.disabled = false;
    checkBtn.textContent = "Check this page";
  }
});
