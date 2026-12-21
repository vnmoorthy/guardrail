// Shared helpers for the popup and options pages: settings, API calls,
// formatting, and the trial-reminder .ics file (ported from src/lib/ics.ts).
/* exported Guardrail */

const Guardrail = (() => {
  const DEFAULTS = Object.freeze({
    apiBase: "http://localhost:3000",
    showPill: true,
  });

  // ---------- settings ----------

  async function getSettings() {
    const stored = await chrome.storage.sync.get(DEFAULTS);
    return { ...DEFAULTS, ...stored, apiBase: normalizeBase(stored.apiBase) || DEFAULTS.apiBase };
  }

  async function saveSettings(patch) {
    await chrome.storage.sync.set(patch);
    return getSettings();
  }

  /** "localhost:3000/" -> "http://localhost:3000". Returns "" if unusable. */
  function normalizeBase(value) {
    let v = String(value || "").trim();
    if (!v) return "";
    if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
    try {
      const u = new URL(v);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      return "";
    }
  }

  /** Origin pattern for chrome.permissions, e.g. "https://guardrail.example.com/*". */
  function originPattern(base) {
    const u = new URL(base);
    return `${u.protocol}//${u.hostname}/*`;
  }

  function isLocalBase(base) {
    try {
      const h = new URL(base).hostname;
      return h === "localhost" || h === "127.0.0.1";
    } catch {
      return false;
    }
  }

  async function hasHostAccess(base) {
    if (isLocalBase(base)) return true;
    try {
      return await chrome.permissions.contains({ origins: [originPattern(base)] });
    } catch {
      return false;
    }
  }

  // ---------- API ----------

  class ApiError extends Error {
    constructor(kind, message, extra = {}) {
      super(message);
      this.kind = kind; // "offline" | "timeout" | "key_missing" | "server" | "bad_input" | ...
      Object.assign(this, extra);
    }
  }

  async function request(base, path, { method = "GET", body, timeoutMs = 45000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        cache: "no-store",
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new ApiError("timeout", "Guardrail took too long to answer. Try again in a moment.");
      }
      throw new ApiError("offline", `Can't reach Guardrail at ${base}.`);
    } finally {
      clearTimeout(timer);
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON answer */
    }
    if (!res.ok) {
      const code = (json && json.code) || "";
      const message = (json && json.error) || `Guardrail answered with HTTP ${res.status}.`;
      if (code === "key_missing") throw new ApiError("key_missing", message, { status: res.status });
      if (res.status === 404 && !json) {
        throw new ApiError("not_guardrail", `${base} doesn't look like a Guardrail server.`, { status: 404 });
      }
      throw new ApiError(code || "server", message, { status: res.status });
    }
    if (json === null) {
      throw new ApiError("not_guardrail", `${base} doesn't look like a Guardrail server.`);
    }
    return json;
  }

  const api = {
    health: (base) => request(base, "/api/health", { timeoutMs: 5000 }),
    check: (base, body) => request(base, "/api/check", { method: "POST", body, timeoutMs: 60000 }),
    approve: (base, id) =>
      request(base, "/api/log/approve", { method: "POST", body: { id, source: "extension" }, timeoutMs: 10000 }),
  };

  // ---------- formatting ----------

  /** "$19.99" for US dollars; other currencies show their code ("EUR 149.00"), never "$". */
  const money = (n, currency = "USD") => {
    if (typeof n !== "number" || !Number.isFinite(n)) return null;
    const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
    try {
      return n.toLocaleString("en-US", {
        style: "currency",
        currency: code,
        currencyDisplay: code === "USD" ? "symbol" : "code",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      return `${n.toFixed(2)} ${code}`;
    }
  };

  /**
   * The page address to send with a check: no query string or fragment
   * (checkout URLs carry session tokens and email addresses) and never longer
   * than the server accepts.
   */
  function cleanPageUrl(raw) {
    if (!raw || !/^https?:/i.test(raw)) return undefined;
    try {
      const u = new URL(raw);
      u.search = "";
      u.hash = "";
      const s = u.toString();
      return s.length <= 2048 ? s : u.origin + "/";
    } catch {
      return undefined;
    }
  }

  const PERIOD = {
    weekly: { short: "/wk", long: "per week" },
    biweekly: { short: "/2 wk", long: "every 2 weeks" },
    monthly: { short: "/mo", long: "per month" },
    quarterly: { short: "/quarter", long: "per quarter" },
    semiannual: { short: "/6 mo", long: "every 6 months" },
    annual: { short: "/yr", long: "per year" },
    one_time: { short: "", long: "one-time" },
    other: { short: "", long: "" },
  };

  function seconds(ms) {
    if (typeof ms !== "number") return "";
    return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  // ---------- .ics (port of src/lib/ics.ts) ----------

  const pad = (n) => String(n).padStart(2, "0");
  const dateOnly = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const utcStamp = (d) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

  const reminderLeadDays = (trialDays) => (trialDays > 3 ? 2 : 1);

  function escapeIcsText(s) {
    return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  }

  function foldLine(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const parts = [];
    let current = "";
    let bytes = 0;
    for (const ch of line) {
      const len = enc.encode(ch).length;
      const limit = parts.length === 0 ? 75 : 74;
      if (bytes + len > limit) {
        parts.push(current);
        current = "";
        bytes = 0;
      }
      current += ch;
      bytes += len;
    }
    parts.push(current);
    return parts.join("\r\n ");
  }

  function trialReminderIcs({ title, trialDays, start = new Date(), url, details }) {
    const lead = reminderLeadDays(trialDays);
    const remindOn = new Date(start);
    remindOn.setDate(remindOn.getDate() + Math.max(0, trialDays - lead));
    const dayAfter = new Date(remindOn);
    dayAfter.setDate(dayAfter.getDate() + 1);
    const converts = new Date(start);
    converts.setDate(converts.getDate() + trialDays);

    const description = [
      `Your ${trialDays}-day free trial of ${title} converts to paid on ${converts.toDateString()}.`,
      details ? `Terms: ${details}` : "",
      "Cancel before then if you don't want to keep it.",
      url ? `Manage it here: ${url}` : "",
      "Reminder created by Guardrail.",
    ]
      .filter(Boolean)
      .join("\n");

    const uid = `${utcStamp(start)}-${Math.random().toString(36).slice(2, 10)}@guardrail.local`;
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Guardrail//Trial reminder//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${utcStamp(new Date())}`,
      `DTSTART;VALUE=DATE:${dateOnly(remindOn)}`,
      `DTEND;VALUE=DATE:${dateOnly(dayAfter)}`,
      `SUMMARY:${escapeIcsText(`Cancel ${title} trial before it converts`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      ...(url ? [`URL:${url}`] : []),
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(`${title} trial converts to paid in ${lead} day${lead === 1 ? "" : "s"}`)}`,
      "TRIGGER:PT9H",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ];
    return { ics: lines.map(foldLine).join("\r\n") + "\r\n", remindOn, converts, lead };
  }

  function icsFilename(title) {
    const slug = String(title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    return `${slug || "trial"}-reminder.ics`;
  }

  /** Save a file from an extension page without the "downloads" permission. */
  function downloadText(text, filename, type) {
    const blobUrl = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }

  // ---------- DOM ----------

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : String(v));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  return {
    DEFAULTS,
    getSettings,
    saveSettings,
    normalizeBase,
    originPattern,
    isLocalBase,
    hasHostAccess,
    ApiError,
    api,
    money,
    cleanPageUrl,
    PERIOD,
    seconds,
    hostOf,
    trialReminderIcs,
    icsFilename,
    downloadText,
    h,
  };
})();
