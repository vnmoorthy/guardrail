#!/usr/bin/env node
/**
 * Guardrail Enforce — Claude Code PreToolUse gate (EXPERIMENTAL).
 *
 * Plain Node, no dependencies. Reads the PreToolUse JSON on stdin and:
 *   - exits silently (no decision) for anything that is not a purchase action;
 *   - allows (also silently, so normal permission flow still applies) only when
 *     Guardrail's activity log has a fresh agent check (source "mcp", < 15 min)
 *     that is ALLOW or was approved by the user;
 *   - otherwise denies the tool call with the official hookSpecificOutput
 *     permissionDecision format (fail closed for purchase actions only).
 *
 * See hooks/README.md for what it can and cannot stop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WINDOW_MS = 15 * 60 * 1000;
const FUTURE_SKEW_MS = 60 * 1000;

/* ---------- Purchase-action detection ---------- */

const BROWSER_TOOL_RE = /claude-in-chrome|claude_browser|playwright|puppeteer|browser|computer/i;

/** Words that name a purchase-completing control or instruction. */
const PURCHASE_RE =
  /\b(?:buy|pay|place\s+(?:your\s+|my\s+|the\s+)?order|subscribe|start\s+(?:your\s+|my\s+|a\s+|the\s+)?(?:free\s+)?trial|confirm\s+(?:purchase|order|payment)|checkout|check\s+out|complete\s+(?:order|purchase|payment)|book\s+now|purchase)\b/i;

/** Input fields that describe what a click/key is aimed at. */
const TEXT_FIELDS = [
  "text",
  "action_summary",
  "actionSummary",
  "element",
  "selector",
  "description",
  "label",
  "name",
];

const CLICK_ACTION_RE = /click|submit|tap/i;
const KEY_ACTION_RE = /key|press/i;

function actionString(obj, toolNameHint) {
  const fromInput =
    (typeof obj.action === "string" && obj.action) ||
    (typeof obj.type === "string" && obj.type) ||
    "";
  if (fromInput) return fromInput;
  // mcp__playwright__browser_click -> browser_click
  const hint = String(toolNameHint || "");
  const i = hint.lastIndexOf("__");
  return i >= 0 ? hint.slice(i + 2) : hint;
}

function saysPurchase(obj) {
  for (const f of TEXT_FIELDS) {
    const v = obj[f];
    if (typeof v === "string" && PURCHASE_RE.test(v)) return true;
  }
  return false;
}

/** One action object (a click, submit, key press, or a nested batch). */
function isPurchaseAction(obj, toolNameHint) {
  if (!obj || typeof obj !== "object") return false;

  // browser_batch / multi-step actions: inspect every inner action.
  for (const listKey of ["actions", "steps", "batch", "commands"]) {
    const list = obj[listKey];
    if (Array.isArray(list)) {
      if (list.some((inner) => isPurchaseAction(inner, ""))) return true;
    }
  }

  const action = actionString(obj, toolNameHint);
  const click = CLICK_ACTION_RE.test(action);
  const keyAction = KEY_ACTION_RE.test(action);
  if (!click && !keyAction) return false;

  if (keyAction && !click) {
    // Only Enter/Return is a "confirm" key press.
    const key = String(obj.key ?? obj.text ?? obj.value ?? "").trim();
    const isEnter =
      /^(?:enter|return)$/i.test(key) || /\benter\b/i.test(String(obj.action_summary ?? ""));
    if (!isEnter) return false;
  }

  return saysPurchase(obj);
}

function detectBrowserPurchase(toolName, toolInput) {
  if (Array.isArray(toolInput.actions) || Array.isArray(toolInput.steps)) {
    for (const key of ["actions", "steps", "batch", "commands"]) {
      const list = toolInput[key];
      if (Array.isArray(list) && list.some((inner) => isPurchaseAction(inner, ""))) return true;
    }
  }
  return isPurchaseAction(toolInput, toolName);
}

/** Bash: only obvious payment API calls (POST to Stripe/PayPal checkout or charge endpoints). */
function detectBashPurchase(toolInput) {
  const cmd = toolInput.command;
  if (typeof cmd !== "string") return false;
  const urls = cmd.match(/https?:\/\/[^\s'"`)<>\]]+/gi) || [];
  const paymentUrl = urls.some((u) => {
    try {
      const parsed = new URL(u);
      const host = parsed.hostname.toLowerCase();
      if (!/(^|\.)(stripe\.com|paypal\.com)$/.test(host)) return false;
      return /(checkout|charges?)(\/|$)/i.test(parsed.pathname);
    } catch {
      return false;
    }
  });
  if (!paymentUrl) return false;
  const isPost =
    /\bPOST\b/.test(cmd) || // -X POST, --request POST, POST https://...
    /-X\s*['"]?post\b/i.test(cmd) ||
    /--request[ =]\s*['"]?post\b/i.test(cmd) ||
    /\.post\s*\(/i.test(cmd) ||
    /method\s*[:=]\s*['"]?post/i.test(cmd) ||
    /(?:^|\s)(?:-d|--data(?:-\w+)?|--form|-F)(?:\s|=)/.test(cmd); // curl defaults to POST
  return isPost;
}

function detectPurchase(toolName, toolInput) {
  if (BROWSER_TOOL_RE.test(toolName)) {
    return detectBrowserPurchase(toolName, toolInput) ? { store: storeFromToolInput(toolInput) } : null;
  }
  if (toolName === "Bash") {
    // The payment endpoint's host (api.stripe.com) is not the merchant's store,
    // so a Bash payment call is treated as an undetermined store.
    return detectBashPurchase(toolInput) ? { store: null } : null;
  }
  return null;
}

/* ---------- Store (registrable domain) helpers ---------- */

/** Common two-label public suffixes. Not the full Public Suffix List (no deps allowed). */
const TWO_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.nz", "net.nz", "org.nz",
  "co.jp", "ne.jp", "or.jp", "ac.jp",
  "com.br", "com.mx", "com.ar", "com.co",
  "co.in", "net.in", "org.in",
  "com.sg", "com.hk", "com.tw", "com.cn", "com.tr",
  "co.za", "co.kr", "co.il", "com.ua", "com.pl",
]);

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function registrableDomain(hostname) {
  let h = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.includes(":") || h.startsWith("[") || IPV4_RE.test(h)) return null;
  const labels = h.split(".");
  if (labels.length < 2 || labels.some((l) => !l || !/^[a-z0-9-]+$/.test(l))) return null;
  if (labels.length >= 3) {
    const lastTwo = labels.slice(-2).join(".");
    if (TWO_LABEL_SUFFIXES.has(lastTwo)) return labels.slice(-3).join(".");
  }
  return labels.slice(-2).join(".");
}

function hostOfUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

const URL_KEY_RE = /^(?:url|page_?url|current_?url|href|uri|link|target_?url|navigate_?to|pageUrl|currentUrl)$/i;

function collectUrls(value, key, out, depth = 0) {
  if (depth > 8) return;
  if (typeof value === "string") {
    const v = value.trim();
    if (URL_KEY_RE.test(key || "") && v && !/\s/.test(v)) {
      out.push(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`);
    } else if (/^https?:\/\//i.test(v) && !/\s/.test(v)) {
      out.push(v);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, key, out, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectUrls(v, k, out, depth + 1);
  }
}

/** The single store named in the tool input, or null when unknown/ambiguous. */
function storeFromToolInput(toolInput) {
  const urls = [];
  collectUrls(toolInput, "", urls);
  const domains = new Set();
  for (const u of urls) {
    const d = registrableDomain(hostOfUrl(u));
    if (d) domains.add(d);
  }
  return domains.size === 1 ? [...domains][0] : null;
}

function storeOfEntry(entry) {
  if (typeof entry.site === "string" && entry.site.trim()) {
    const raw = entry.site.trim().toLowerCase();
    const d = registrableDomain(raw);
    if (d) return d;
    // A saved site is usually already a registrable domain ("pragprog.com").
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(raw)) return registrableDomain(raw) || raw;
  }
  if (typeof entry.url === "string" && entry.url.trim()) {
    return registrableDomain(hostOfUrl(entry.url.trim()));
  }
  return null;
}

/* ---------- Verdict against Guardrail's data ---------- */

function guardrailHome() {
  if (process.env.GUARDRAIL_HOME) return process.env.GUARDRAIL_HOME;
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..");
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const NEXT_STEP =
  'Call check_purchase first, or show the user the Guardrail verdict and wait for them to press "Approve anyway" in Guardrail.';

function evaluate({ store }) {
  const home = guardrailHome();
  const rulesPath = path.join(home, "data", "rules.json");
  const logPath = path.join(home, "data", "activity_log.json");
  const forStore = store ? ` for ${store}` : "";

  // A missing rules.json is the normal new-user state: defaults apply and
  // nothing is paused. A file that exists but can't be parsed still fails closed.
  let rules = {};
  try {
    rules = readJson(rulesPath);
    if (!rules || typeof rules !== "object" || Array.isArray(rules)) throw new Error("not an object");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      rules = {};
    } else {
      return deny(`Guardrail's rules data${forStore} is unreadable, so this purchase can't be verified. ${NEXT_STEP}`);
    }
  }

  if (rules.agent_purchases_paused === true) {
    return deny(
      `Guardrail: agent purchases are paused${forStore}. Do not complete this purchase — tell the user that agent buying is paused in Guardrail. ${NEXT_STEP}`
    );
  }

  let log;
  try {
    log = readJson(logPath);
    if (!Array.isArray(log)) throw new Error("not an array");
  } catch {
    return deny(`Guardrail's activity log${forStore} is missing or unreadable, so this purchase can't be verified. ${NEXT_STEP}`);
  }

  const now = Date.now();
  const fresh = log
    .filter((e) => e && e.kind === "check" && e.source === "mcp" && typeof e.timestamp === "string")
    .map((e) => ({ e, ts: Date.parse(e.timestamp) }))
    .filter(({ ts }) => Number.isFinite(ts) && now - ts >= -FUTURE_SKEW_MS && now - ts <= WINDOW_MS)
    .sort((a, b) => b.ts - a.ts);

  const approved = new Set(
    log.filter((e) => e && e.kind === "override" && typeof e.override_of === "string").map((e) => e.override_of)
  );

  let latest = null;
  if (store) {
    const forStore = fresh.filter(({ e }) => storeOfEntry(e) === store);
    if (forStore.length === 0) {
      return deny(`Guardrail has no agent check (check_purchase) in the last 15 minutes for ${store}. ${NEXT_STEP}`);
    }
    latest = forStore[0].e;
  } else {
    if (fresh.length === 0) {
      return deny(`Guardrail has no agent check (check_purchase) in the last 15 minutes. ${NEXT_STEP}`);
    }
    latest = fresh[0].e;
  }

  if (latest.decision === "ALLOW" || approved.has(latest.id)) return { allow: true };

  return deny(`Guardrail's latest agent check for this purchase${forStore} is ${latest.decision}, not ALLOW. ${NEXT_STEP}`);
}

/* ---------- Output ---------- */

function deny(reason) {
  return {
    deny: true,
    reason,
  };
}

function emitDeny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }) + "\n"
  );
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let raw;
  try {
    raw = await readStdin();
  } catch {
    return; // cannot read input: no purchase action identified
  }
  if (!raw.trim()) return;

  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    emitDeny(`Guardrail hook could not read its PreToolUse input, so the action can't be verified. ${NEXT_STEP}`);
    return;
  }
  if (!input || typeof input !== "object") return;

  const toolName = typeof input.tool_name === "string" ? input.tool_name : "";
  const toolInput = input.tool_input && typeof input.tool_input === "object" ? input.tool_input : {};

  const hit = detectPurchase(toolName, toolInput);
  if (!hit) return; // not a purchase action: exit silently with no decision

  const verdict = evaluate(hit);
  if (verdict.deny) emitDeny(verdict.reason);
  // allow: exit 0 with no output, so normal permission flow still applies
}

main().catch(() => {
  // Never crash into a non-blocking error for non-purchase tools; stay silent.
});
