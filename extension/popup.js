// Guardrail popup: reads the active tab, asks the Guardrail API for a verdict,
// and shows it with evidence, costs and actions (copy, .ics, approve anyway).
/* global Guardrail, guardrailGrabPage */

const { api, h, money, PERIOD, seconds, hostOf } = Guardrail;

const $ = (id) => document.getElementById(id);
const ui = {
  status: $("status"),
  statusText: $("status-text"),
  banner: $("banner"),
  composer: $("composer"),
  form: $("form"),
  intent: $("intent"),
  check: $("check"),
  checkLabel: $("check-label"),
  site: $("site"),
  siteIcon: $("site-icon"),
  siteName: $("site-name"),
  out: $("out"),
};

const state = {
  settings: null,
  tab: null,
  restricted: null, // friendly reason when the page can't be read
  health: null,
  running: false,
  timer: null,
};

// ---------- icons ----------

const SVG_NS = "http://www.w3.org/2000/svg";
function icon(paths, { stroke = 2 } = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(stroke));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
const ICONS = {
  check: () => icon(["M5 12.5l4.5 4.5L19 7.5"], { stroke: 2.6 }),
  ask: () => icon(["M9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.5", "M12 18h.01"], { stroke: 2.6 }),
  block: () => icon(["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M5.7 5.7l12.6 12.6"], { stroke: 2.4 }),
  alert: () => icon(["M12 9v4", "M12 17h.01", "M10.3 3.9L2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"]),
  plug: () => icon(["M9 2v6", "M15 2v6", "M6 8h12v3a6 6 0 0 1-12 0V8z", "M12 17v5"]),
  key: () => icon(["M15.5 7.5a3.5 3.5 0 1 1-4.95 4.95A3.5 3.5 0 0 1 15.5 7.5z", "M10.5 12.5L3 20", "M6 17l2 2", "M8 15l2 2"]),
  lock: () => icon(["M6 11h12v10H6z", "M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"]),
  copy: () => icon(["M9 9h11v11H9z", "M5 15H4V4h11v1"]),
  calendar: () => icon(["M4 6h16v15H4z", "M4 10h16", "M8 3v4", "M16 3v4"]),
  shield: () => icon(["M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z", "M9 12l2 2 4-4"]),
  refresh: () => icon(["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"]),
};

// ---------- small UI helpers ----------

function toast(message) {
  document.querySelector(".toast")?.remove();
  const t = h("div", { class: "toast", role: "status" }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

function setStatus(kind, text, title) {
  ui.status.className = `status ${kind}`;
  ui.statusText.textContent = text;
  ui.status.title = title || text;
}

function notice(kind, iconFn, title, body, actions = []) {
  return h(
    "div",
    { class: `notice ${kind}`, role: kind === "bad" ? "alert" : "status" },
    iconFn(),
    h(
      "div",
      null,
      h("strong", null, title),
      typeof body === "string" ? h("p", null, body) : body,
      actions.length ? h("div", { class: "actions" }, actions) : null
    )
  );
}

/** Hide the intent form while a check runs or a verdict is on screen. */
function setComposer(open) {
  ui.form.hidden = !open;
  document.body.classList.toggle("has-result", !open);
}

function setBanner(node) {
  ui.banner.replaceChildren(...(node ? [node] : []));
}

function setRunning(on) {
  state.running = on;
  ui.check.disabled = on || Boolean(state.restricted);
  ui.intent.disabled = on;
  ui.out.setAttribute("aria-busy", on ? "true" : "false");
  ui.check.querySelector("svg, .spinner")?.replaceWith(on ? h("span", { class: "spinner", "aria-hidden": "true" }) : ICONS.shield());
  ui.checkLabel.textContent = on ? "Reading the fine print…" : "Check this page";
}

function shortModel(model) {
  if (!model) return "";
  return String(model).split("/").pop();
}

function openApp(path) {
  chrome.tabs.create({ url: `${state.settings.apiBase}${path}` });
  window.close();
}

// ---------- restricted pages ----------

function restrictedReason(url) {
  if (!url) return null;
  if (/^(chrome|edge|brave|opera|vivaldi|about|devtools|view-source|chrome-extension|chrome-search):/i.test(url)) {
    return "Browser pages like this one can't be read by extensions. Open a store's checkout or pricing page and try again.";
  }
  if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url)) {
    return "Chrome doesn't let extensions read the Web Store. Open a store's checkout or pricing page instead.";
  }
  if (/\.pdf($|[?#])/i.test(url)) {
    return "Guardrail can't read PDFs in the browser viewer yet. Open the plan's web page, or paste the text into the Guardrail web app.";
  }
  return null;
}

function friendlyGrabError(err) {
  const msg = String((err && err.message) || err || "");
  if (/file:/i.test(msg) || /^file:/i.test(state.tab?.url || "")) {
    return "To check local files, turn on “Allow access to file URLs” for Guardrail in chrome://extensions.";
  }
  if (/chrome:\/\/|cannot be scripted|extensions gallery|webstore/i.test(msg)) {
    return "Chrome doesn't let extensions read this page. Open a store's checkout or pricing page and try again.";
  }
  if (/No tab with id|Frame with ID|was removed|tab was closed/i.test(msg)) {
    return "The page changed while Guardrail was reading it. Try again.";
  }
  if (/Cannot access contents|Missing host permission|permission/i.test(msg)) {
    return "Guardrail needs your OK to read this page. Click the Guardrail icon in the toolbar while you're on the page, then press Check.";
  }
  return "Guardrail couldn't read this page. Reload it and try again.";
}

async function grabActiveTab(tabId) {
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func: guardrailGrabPage });
    if (injection && injection.result) return injection.result;
    throw new Error("empty result");
  } catch (err) {
    // Opened from the on-page pill, activeTab may not be granted. The content
    // script (already running on checkout-like pages) can read it instead.
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: "guardrail:grab" });
      if (res && res.pageText) return res;
    } catch {
      /* no content script on this page */
    }
    throw new Error(friendlyGrabError(err));
  }
}

// ---------- health / banners ----------

let healthSeq = 0;
async function refreshHealth() {
  const seq = ++healthSeq;
  const stale = () => seq !== healthSeq;
  const base = state.settings.apiBase;
  setStatus("pending", "Connecting…", `Checking ${base}`);

  if (!(await Guardrail.hasHostAccess(base))) {
    if (stale()) return null;
    setStatus("warn", "Needs access", `Guardrail needs permission to reach ${base}`);
    setBanner(
      notice("warn", ICONS.lock, `Allow access to ${hostOf(base) || base}`, "Your Guardrail server is on another address. Chrome needs your OK before the extension can talk to it.", [
        h("button", { class: "btn btn-primary", type: "button", onclick: grantHostAccess }, "Allow access"),
        h("button", { class: "btn", type: "button", onclick: () => chrome.runtime.openOptionsPage() }, "Settings"),
      ])
    );
    return null;
  }

  try {
    const health = await api.health(base);
    if (stale()) return health;
    state.health = health;
    if (!health.keyConfigured) {
      setStatus("warn", "API key missing", "The Guardrail server is running but has no Fireworks API key.");
      setBanner(
        notice(
          "warn",
          ICONS.key,
          "Add your Fireworks API key",
          h("p", null, "Put ", h("code", null, "FIREWORKS_API_KEY=…"), " in ", h("code", null, ".env.local"), " in the guardrail folder, then restart ", h("code", null, "npm run dev"), "."),
          [h("button", { class: "btn", type: "button", onclick: refreshHealth }, ICONS.refresh(), "Check again")]
        )
      );
    } else {
      setStatus("ok", "Connected", `Connected to ${base} · model ${health.model} · v${health.version}`);
      setBanner(null);
    }
    return health;
  } catch (err) {
    if (stale()) return null;
    state.health = null;
    setStatus("bad", "Server offline", `Can't reach ${base}`);
    setBanner(
      notice(
        "bad",
        ICONS.plug,
        "Guardrail server isn't running",
        h("p", null, "Start it with ", h("code", null, "npm run dev"), " in the guardrail folder, or point the extension at another address. ", h("span", { class: "sr-only" }, String(err.message || ""))),
        [
          h("button", { class: "btn", type: "button", onclick: refreshHealth }, ICONS.refresh(), "Retry"),
          h("button", { class: "btn", type: "button", onclick: () => chrome.runtime.openOptionsPage() }, "Change address"),
        ]
      )
    );
    return null;
  }
}

function grantHostAccess() {
  // Must be called straight from the click (user gesture), before any await.
  const origins = [Guardrail.originPattern(state.settings.apiBase)];
  chrome.permissions.request({ origins }).then(
    (granted) => (granted ? refreshHealth() : toast("Access not granted")),
    () => toast("Chrome refused the permission request")
  );
}

// ---------- the check ----------

const STEPS = ["Reading the page", "Extracting the terms with evidence", "Applying your rules"];

function renderLoading() {
  const started = performance.now();
  const timer = h("span", { class: "timer" }, "0.0 s");
  const items = STEPS.map((s, i) => h("li", { class: i === 0 ? "active" : "" }, s));
  ui.out.replaceChildren(
    h(
      "div",
      { class: "card loading" },
      h("div", { class: "loading-row" }, h("span", null, "Checking against your rules"), timer),
      h("ul", { class: "steps" }, items),
      h("div", { class: "skeleton", style: "width: 90%" }),
      h("div", { class: "skeleton", style: "width: 70%" })
    )
  );
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    timer.textContent = `${((performance.now() - started) / 1000).toFixed(1)} s`;
  }, 100);
  return {
    step(n) {
      items.forEach((li, i) => (li.className = i < n ? "done" : i === n ? "active" : ""));
    },
    stop() {
      clearInterval(state.timer);
    },
  };
}

function renderError({ title, message, kind = "bad", iconFn = ICONS.alert, retry = true, extra = [] }) {
  ui.out.replaceChildren(
    notice(kind, iconFn, title, message, [
      ...(retry ? [h("button", { class: "btn", type: "button", onclick: runCheck }, ICONS.refresh(), "Try again")] : []),
      ...extra,
    ])
  );
}

async function runCheck() {
  if (state.running || state.restricted) return;
  const tab = state.tab;
  if (!tab || tab.id === undefined) {
    renderError({ title: "No page to check", message: "Open a checkout or pricing page, then try again.", retry: false });
    return;
  }
  setRunning(true);
  setComposer(false);
  const loading = renderLoading();
  try {
    const page = await grabActiveTab(tab.id);
    if (!page.pageText || page.pageText.replace(/\s+/g, "").length < 20) {
      throw Object.assign(new Error("This page has almost no text yet. Wait for it to finish loading, then try again."), { title: "Nothing to read" });
    }
    loading.step(1);
    const slow = setTimeout(() => loading.step(2), 1400);
    const url = Guardrail.cleanPageUrl(page.url);
    const intent = ui.intent.value.trim() || undefined;
    let result;
    try {
      result = await api.check(state.settings.apiBase, { url, pageText: page.pageText, intent, source: "extension" });
    } finally {
      clearTimeout(slow);
    }
    loading.stop();
    renderVerdict(result, { pageTitle: page.title });
    chrome.storage.session
      .set({ [`result:${tab.id}`]: { result, pageTitle: page.title, url: tab.url, at: Date.now(), intent: intent || "" } })
      .catch(() => {});
  } catch (err) {
    loading.stop();
    setComposer(true);
    showCheckError(err);
  } finally {
    setRunning(false);
  }
}

function showCheckError(err) {
  const base = state.settings.apiBase;
  if (err instanceof Guardrail.ApiError) {
    switch (err.kind) {
      case "offline":
        refreshHealth();
        return renderError({ title: "Can't reach Guardrail", message: `Nothing answered at ${base}. Start the server with npm run dev, then try again.`, iconFn: ICONS.plug });
      case "key_missing":
        refreshHealth();
        return renderError({ title: "API key missing", message: err.message, kind: "warn", iconFn: ICONS.key });
      case "timeout":
        return renderError({ title: "That took too long", message: err.message, kind: "warn" });
      case "llm_failed":
        return renderError({ title: "The model didn't answer", message: `${err.message} Nothing was charged to you; try again.`, kind: "warn" });
      case "forbidden":
        return renderError({ title: "Request refused", message: err.message, retry: false });
      case "busy":
        return renderError({ title: "Guardrail is busy", message: err.message, kind: "warn" });
      case "not_guardrail":
        return renderError({
          title: "Wrong server address",
          message: err.message,
          extra: [h("button", { class: "btn", type: "button", onclick: () => chrome.runtime.openOptionsPage() }, "Settings")],
        });
      default:
        return renderError({ title: "Guardrail couldn't check this page", message: err.message });
    }
  }
  renderError({ title: err.title || "Couldn't read this page", message: err.message || String(err) });
}

// ---------- verdict card ----------

const HEAD = {
  ALLOW: { word: "ALLOW", sub: "Fits your rules. You're good to go.", icon: ICONS.check },
  ASK: { word: "ASK ME", sub: "Worth a second look before you pay.", icon: ICONS.ask },
  BLOCK: { word: "BLOCK", sub: "This breaks your rules. Don't pay yet.", icon: ICONS.block },
};
const SEVERITY_ORDER = { block: 0, ask: 1, info: 2 };
const SEVERITY_LABEL = { block: "Block", ask: "Ask", info: "Note" };

function costCell(label, value, suffix, title) {
  return h(
    "div",
    { class: "cost", title: title || null },
    h("dt", null, label),
    value === null ? h("dd", { class: "none" }, "—") : h("dd", null, value, suffix ? h("small", null, ` ${suffix}`) : null)
  );
}

function renderVerdict(r, { pageTitle = "", checkedAt = null } = {}) {
  const head = HEAD[r.decision] || HEAD.ASK;
  const site = r.site || hostOf(r.url) || "this page";
  const costs = r.costs || {};
  const period = PERIOD[costs.billing_period] || PERIOD.other;
  const cur = costs.currency || "USD";
  const recurring = costs.billing_period === "one_time" ? null : money(costs.recurring, cur);
  const reasons = [...(r.reasons || [])].sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
  const trialDays = Number(r.trial_days) || 0;

  const hasCosts = [costs.due_today, recurring, costs.first_year_total].some((v) => v !== null && v !== undefined);

  const actions = [
    h("button", { class: "btn", type: "button", onclick: () => copySummary(r) }, ICONS.copy(), "Copy summary"),
  ];
  if (trialDays > 0) {
    actions.push(
      h("button", { class: "btn", type: "button", onclick: () => downloadReminder(r, pageTitle) }, ICONS.calendar(), "Trial reminder (.ics)")
    );
  }
  if (r.decision !== "ALLOW" && r.id) {
    const approve = h("button", { class: "btn wide", type: "button" }, "Approve anyway");
    approve.addEventListener("click", () => approveAnyway(r, approve));
    actions.push(approve);
  }
  actions.push(
    h("button", { class: "btn btn-ghost", type: "button", onclick: runCheck }, ICONS.refresh(), "Re-check"),
    h("button", { class: "btn btn-ghost", type: "button", onclick: () => { ui.out.replaceChildren(); setComposer(true); ui.intent.focus(); } }, "Check another")
  );

  const card = h(
    "article",
    { class: `card verdict ${r.decision}`, "aria-label": `Verdict: ${head.word}` },
    h(
      "div",
      { class: "verdict-head" },
      h("div", { class: "verdict-icon" }, head.icon()),
      h(
        "div",
        null,
        h("div", { class: "verdict-word" }, head.word),
        h("div", { class: "verdict-sub" }, head.sub),
        r.intent ? h("div", { class: "verdict-intent", title: r.intent }, `For: ${r.intent}`) : null
      )
    ),
    hasCosts
      ? h(
          "dl",
          { class: "costs", style: "margin:0" },
          costCell("Due today", money(costs.due_today, cur)),
          costCell("Then", recurring, recurring ? period.short : ""),
          costCell(
            "First year",
            costs.upfront_charge_unknown ? null : money(costs.first_year_total, cur),
            costs.first_year_is_minimum ? "at least" : "est.",
            costs.upfront_charge_unknown
              ? "The page shows a monthly figure for a term billed up front, but not the amount charged."
              : "Estimated from the prices on the page; intro prices and taxes may change it."
          )
        )
      : null,
    reasons.length
      ? h(
          "ul",
          { class: "reasons" },
          reasons.map((reason) =>
            h(
              "li",
              { class: "reason" },
              h("span", { class: `chip ${reason.severity}` }, SEVERITY_LABEL[reason.severity] || reason.severity),
              h("span", { class: "reason-msg" }, reason.message),
              reason.evidence ? h("blockquote", { class: "quote" }, `“${reason.evidence}”`) : null,
              reason.evidence_unverified ? h("span", { class: "unverified" }, "The model's quote wasn't found on the page — double-check this one.") : null
            )
          )
        )
      : h("p", { class: "empty-reasons" }, "No catches found against your rules."),
    exitSection(r),
    h("div", { class: "verdict-actions" }, actions),
    h(
      "div",
      { class: "meta" },
      h("span", { title: r.model || "" }, [site, shortModel(r.model)].filter(Boolean).join(" · ")),
      h(
        "span",
        null,
        checkedAt ? `checked ${timeAgo(checkedAt)}` : seconds(r.latency_ms),
        r.text_trimmed ? " · long page trimmed" : ""
      )
    )
  );
  ui.out.replaceChildren(card, h("p", { class: "disclaimer" }, "Guidance, not financial or legal advice. Guardrail can misread pages."));
}

const EXIT_NOT_STATED = "Not stated on this page. Ask the seller.";
const EXIT_LABELS = [
  ["refund", "Refund"],
  ["cancel", "How to cancel"],
  ["early_exit", "Cost to leave early"],
];

/** "How do I get out?" lines from the server's exit field (plain text, page quotes verified server-side). */
function exitLines(r) {
  const exit = r.exit || {};
  return EXIT_LABELS.map(([key, label]) => {
    const t = exit[key];
    return t && t.text && t.quote ? { label, text: t.text, quote: t.quote } : { label, text: EXIT_NOT_STATED, quote: null };
  });
}

function exitSection(r) {
  return h(
    "section",
    { class: "exit", "aria-label": "How do I get out?" },
    h("h3", { class: "exit-title" }, "How do I get out?"),
    h(
      "dl",
      null,
      exitLines(r).map((l) =>
        h(
          "div",
          { class: "exit-row" },
          h("dt", null, l.label),
          h("dd", { class: l.quote ? "" : "none" }, l.text, l.quote ? h("blockquote", { class: "quote" }, `“${l.quote}”`) : null)
        )
      )
    )
  );
}

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

// ---------- actions ----------

function summaryText(r) {
  const head = HEAD[r.decision] || HEAD.ASK;
  const c = r.costs || {};
  const period = PERIOD[c.billing_period] || PERIOD.other;
  const lines = [`Guardrail: ${head.word} — ${r.site || hostOf(r.url) || "this page"}`];
  if (r.intent) lines.push(`Buying: ${r.intent}`);
  const costBits = [];
  const cur = c.currency || "USD";
  if (money(c.due_today, cur)) costBits.push(`Due today ${money(c.due_today, cur)}`);
  if (c.billing_period !== "one_time" && money(c.recurring, cur)) costBits.push(`then ${money(c.recurring, cur)} ${period.long}`.trim());
  if (money(c.first_year_total, cur)) costBits.push(`first year ≈ ${money(c.first_year_total, cur)}`);
  if (costBits.length) lines.push(costBits.join(", "));
  if (r.reasons && r.reasons.length) {
    lines.push("", "Why:");
    for (const reason of r.reasons) {
      lines.push(`- [${(SEVERITY_LABEL[reason.severity] || reason.severity).toUpperCase()}] ${reason.message}${reason.evidence ? ` — “${reason.evidence}”` : ""}`);
    }
  }
  lines.push("", "How do I get out?");
  for (const l of exitLines(r)) lines.push(`- ${l.label}: ${l.text}${l.quote ? ` — “${l.quote}”` : ""}`);
  if (r.url) lines.push("", r.url);
  lines.push("", `Checked by Guardrail (${shortModel(r.model)}, ${seconds(r.latency_ms)}). Guidance, not financial or legal advice.`);
  return lines.join("\n");
}

async function copySummary(r) {
  const text = summaryText(r);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast("Summary copied");
}

function downloadReminder(r, pageTitle) {
  const site = r.site || hostOf(r.url) || "";
  const title = (pageTitle && pageTitle.length <= 60 ? pageTitle : "") || site || "your free trial";
  const trialDays = Number(r.trial_days);
  const details = r.extraction?.trial_converts_on_or_after?.value || undefined;
  const { ics, remindOn } = Guardrail.trialReminderIcs({ title, trialDays, url: r.url, details });
  Guardrail.downloadText(ics, Guardrail.icsFilename(site || title), "text/calendar");
  toast(`Reminder saved for ${remindOn.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`);
}

let confirmTimer = null;
async function approveAnyway(r, button) {
  if (button.dataset.state === "done" || button.dataset.state === "busy") return;
  if (button.dataset.state !== "confirm") {
    button.dataset.state = "confirm";
    button.classList.add("btn-danger-soft");
    button.textContent = `Confirm: go ahead despite ${r.decision === "BLOCK" ? "the block" : "the warning"}`;
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => {
      if (button.dataset.state === "confirm") {
        button.dataset.state = "";
        button.classList.remove("btn-danger-soft");
        button.textContent = "Approve anyway";
      }
    }, 4000);
    return;
  }
  clearTimeout(confirmTimer);
  button.dataset.state = "busy";
  button.disabled = true;
  button.replaceChildren(h("span", { class: "spinner", "aria-hidden": "true" }), "Logging…");
  try {
    await api.approve(state.settings.apiBase, r.id);
    button.dataset.state = "done";
    button.classList.remove("btn-danger-soft");
    button.classList.add("done");
    button.replaceChildren(ICONS.check(), "Approved — logged in Activity");
    toast("Override logged");
  } catch (err) {
    button.dataset.state = "";
    button.disabled = false;
    button.classList.remove("btn-danger-soft");
    button.textContent = "Approve anyway";
    toast(err.message || "Couldn't log the approval");
  }
}

// ---------- startup ----------

async function init() {
  state.settings = await Guardrail.getSettings();

  $("open-rules").addEventListener("click", () => openApp("/rules"));
  $("open-activity").addEventListener("click", () => openApp("/activity"));
  $("open-settings").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
  ui.status.addEventListener("click", refreshHealth);
  ui.form.addEventListener("submit", (e) => {
    e.preventDefault();
    runCheck();
  });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tab = tab || null;
  if (tab) {
    chrome.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => {});
    const host = hostOf(tab.url || "");
    if (host) {
      ui.site.hidden = false;
      ui.siteName.textContent = host;
      ui.site.title = tab.title || host;
      if (tab.favIconUrl && /^https?:/.test(tab.favIconUrl)) {
        ui.siteIcon.src = tab.favIconUrl;
        ui.siteIcon.hidden = false;
        ui.siteIcon.onerror = () => (ui.siteIcon.hidden = true);
      }
    }
    state.restricted = restrictedReason(tab.url);
  }

  const healthPromise = refreshHealth();

  if (state.restricted) {
    ui.check.disabled = true;
    ui.out.replaceChildren(notice("warn", ICONS.lock, "Guardrail can't read this page", state.restricted));
    return;
  }

  // Restore the last verdict for this tab (the popup closes on every click outside it).
  let restored = false;
  if (tab) {
    const key = `result:${tab.id}`;
    const saved = (await chrome.storage.session.get(key).catch(() => ({})))[key];
    if (saved && saved.url === tab.url && Date.now() - saved.at < 30 * 60 * 1000) {
      ui.intent.value = saved.intent || "";
      setComposer(false);
      renderVerdict(saved.result, { pageTitle: saved.pageTitle, checkedAt: saved.at });
      restored = true;
    }
  }

  // Opened from the on-page "check before you pay" pill: run straight away.
  const { pendingCheck } = await chrome.storage.session.get("pendingCheck").catch(() => ({}));
  if (pendingCheck) chrome.storage.session.remove("pendingCheck").catch(() => {});
  if (pendingCheck && tab && pendingCheck.tabId === tab.id && Date.now() - pendingCheck.at < 60000) {
    await healthPromise;
    if (state.health && state.health.keyConfigured) {
      runCheck();
      return;
    }
  }
  if (!restored) ui.intent.focus();
}

init().catch((err) => {
  renderError({ title: "Guardrail couldn't start", message: String(err && err.message ? err.message : err), retry: false });
});
