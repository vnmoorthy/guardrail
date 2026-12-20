// Guardrail extension settings: server address (with a connection test) and
// the on-page "check before you pay" pill.
/* global Guardrail */

const { h } = Guardrail;
const $ = (id) => document.getElementById(id);
const els = {
  form: $("server-form"),
  base: $("api-base"),
  error: $("api-base-error"),
  test: $("test"),
  save: $("save"),
  reset: $("reset"),
  result: $("test-result"),
  pill: $("show-pill"),
};

let saved = null;

function toast(message) {
  document.querySelector(".toast")?.remove();
  const t = h("div", { class: "toast", role: "status" }, message);
  $("toast-slot").append(t);
  setTimeout(() => t.remove(), 2400);
}

function showError(message) {
  els.error.textContent = message || "";
  els.error.hidden = !message;
  els.base.setAttribute("aria-invalid", message ? "true" : "false");
}

function readBase() {
  const base = Guardrail.normalizeBase(els.base.value);
  if (!base) {
    showError("Enter an address like http://localhost:3000.");
    return null;
  }
  showError("");
  return base;
}

function resultNotice(kind, title, body) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", kind === "ok" ? "M5 12.5l4.5 4.5L19 7.5" : "M12 8v5M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z");
  svg.append(p);
  els.result.replaceChildren(h("div", { class: `notice ${kind}` }, svg, h("div", null, h("strong", null, title), h("p", null, body))));
}

/** Ask for host access to a non-local server. Must run inside the click handler. */
function ensureAccess(base) {
  if (Guardrail.isLocalBase(base)) return Promise.resolve(true);
  return chrome.permissions.request({ origins: [Guardrail.originPattern(base)] }).catch(() => false);
}

let testSeq = 0;
async function testConnection(base) {
  // Only the latest test may write its result (an older, slower one must not
  // overwrite it).
  const seq = ++testSeq;
  els.test.disabled = true;
  els.test.replaceChildren(h("span", { class: "spinner", "aria-hidden": "true" }), "Testing…");
  els.result.replaceChildren();
  const started = performance.now();
  try {
    const health = await Guardrail.api.health(base);
    if (seq !== testSeq) return true;
    const ms = Math.round(performance.now() - started);
    if (health.keyConfigured) {
      resultNotice("ok", "Connected", `Guardrail ${health.version} at ${base} answered in ${ms} ms. Model: ${health.model}.`);
    } else {
      resultNotice("warn", "Connected, but the API key is missing", "Add FIREWORKS_API_KEY to .env.local in the guardrail folder and restart npm run dev.");
    }
    return true;
  } catch (err) {
    if (seq !== testSeq) return false;
    resultNotice(
      "bad",
      "Couldn't connect",
      err.kind === "offline"
        ? `Nothing answered at ${base}. Start the server with npm run dev in the guardrail folder.`
        : err.message || String(err)
    );
    return false;
  } finally {
    if (seq === testSeq) {
      els.test.disabled = false;
      els.test.textContent = "Test connection";
    }
  }
}

els.test.addEventListener("click", () => {
  const base = readBase();
  if (!base) return;
  ensureAccess(base).then((ok) => {
    if (!ok) return resultNotice("warn", "Permission needed", `Chrome needs your OK to let Guardrail reach ${base}.`);
    testConnection(base);
  });
});

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const base = readBase();
  if (!base) return;
  ensureAccess(base).then(async (ok) => {
    if (!ok) return resultNotice("warn", "Not saved", `Chrome needs your OK to let Guardrail reach ${base}.`);
    saved = await Guardrail.saveSettings({ apiBase: base });
    els.base.value = saved.apiBase;
    toast("Saved");
    testConnection(saved.apiBase);
  });
});

els.reset.addEventListener("click", async () => {
  els.base.value = Guardrail.DEFAULTS.apiBase;
  saved = await Guardrail.saveSettings({ apiBase: Guardrail.DEFAULTS.apiBase });
  showError("");
  toast("Using http://localhost:3000");
  testConnection(saved.apiBase);
});

els.base.addEventListener("input", () => showError(""));

els.pill.addEventListener("change", async () => {
  await Guardrail.saveSettings({ showPill: els.pill.checked });
  toast(els.pill.checked ? "On-page reminder on" : "On-page reminder off");
});

const openApp = (path) => chrome.tabs.create({ url: `${(saved || Guardrail.DEFAULTS).apiBase}${path}` });
$("open-rules").addEventListener("click", () => openApp("/rules"));
$("open-activity").addEventListener("click", () => openApp("/activity"));
$("open-home").addEventListener("click", () => openApp("/"));

(async () => {
  saved = await Guardrail.getSettings();
  els.base.value = saved.apiBase;
  els.pill.checked = saved.showPill !== false;
  $("version").textContent = `extension v${chrome.runtime.getManifest().version}`;
  if (await Guardrail.hasHostAccess(saved.apiBase)) testConnection(saved.apiBase);
})();
