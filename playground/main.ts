/**
 * Live demo page (docs/index.html). Re-runs the real rules engine on the three
 * real saved checks, in the browser: no model call, no network request.
 * Bundle: npm run playground
 */
import { judge, siteOf, SAVED_EXTRACTIONS, type SavedExtraction } from "../src/components/rules/preview";
import { computeCosts, formatAmount } from "../src/lib/rules-engine";
import type { Decision, Reason, Rules } from "../src/lib/types";
import balancedRules from "../rules.json";

type PresetId = "strict" | "balanced" | "relaxed";

// Same values as the app's presets (src/components/RulesForm.tsx); Balanced is rules.json.
const PRESETS: Record<PresetId, Rules> = {
  strict: {
    monthly_budget_usd: 50,
    allow_subscriptions: "block",
    max_commitment_months: 1,
    block_if_early_termination_fee: true,
    max_added_fees_percent: 5,
    require_trial_reminder: true,
  },
  balanced: balancedRules as Rules,
  relaxed: {
    monthly_budget_usd: 250,
    allow_subscriptions: "allow",
    max_commitment_months: 12,
    block_if_early_termination_fee: false,
    max_added_fees_percent: 15,
    require_trial_reminder: false,
  },
};

const PAGES: { id: string; label: string }[] = [
  { id: "01-annual-contract-adt-monitoring", label: "ADT monitoring plans" },
  { id: "02-free-trial-coursera-plus", label: "Coursera Plus" },
  { id: "03-one-time-purchase-pragprog", label: "The Pragmatic Programmer ebook" },
];

const STAMP: Record<Decision, { text: string; cls: string; line: string }> = {
  ALLOW: { text: "Allow", cls: "stamp-allow", line: "The agent may pay." },
  ASK: { text: "Ask me", cls: "stamp-ask", line: "The agent must ask you first." },
  BLOCK: { text: "Block", cls: "stamp-block", line: "The agent is stopped." },
};

const PERIOD: Record<string, string> = {
  weekly: "week",
  biweekly: "2 weeks",
  monthly: "month",
  quarterly: "quarter",
  semiannual: "6 months",
  annual: "year",
};

const state: { page: string; rules: Rules } = {
  page: "02-free-trial-coursera-plus",
  rules: { ...PRESETS.balanced },
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function money(n: number | null, currency: string): string {
  return n === null ? "Not shown" : formatAmount(n, currency);
}

function renderReceipt(s: SavedExtraction) {
  const { decision, reasons } = judge(s, state.rules);
  const costs = computeCosts(s.extraction);
  const stamp = STAMP[decision];
  const root = $("#receipt");
  root.replaceChildren();

  const head = el("div", "r-head");
  const site = siteOf(s.sourceUrl);
  const who = el("div");
  who.append(el("p", "r-title", s.title));
  if (site) who.append(el("p", "muted", site));
  const st = el("span", `stamp animate-stamp ${stamp.cls}`, stamp.text);
  head.append(who, st);
  root.append(head);
  root.append(el("p", "r-verdict", stamp.line));
  root.append(el("hr", "receipt-rule"));

  const list = el("ul", "r-reasons");
  const shown = reasons.filter((r) => r.severity !== "info").concat(reasons.filter((r) => r.severity === "info"));
  if (shown.length === 0) list.append(el("li", "muted", "Every rule passes."));
  for (const r of shown) list.append(reasonItem(r));
  root.append(el("p", "r-label", "Why"), list);
  root.append(el("hr", "receipt-rule"));

  const dl = el("dl", "r-costs num");
  const per = costs.billing_period ? PERIOD[costs.billing_period] : null;
  const rows: [string, string][] = [
    ["Due today", money(costs.due_today, costs.currency)],
    [
      "Recurring",
      costs.recurring === null ? "None" : `${formatAmount(costs.recurring, costs.currency)}${per ? ` / ${per}` : ""}`,
    ],
    [
      "First year",
      costs.first_year_total === null
        ? "Not shown"
        : `${costs.first_year_is_minimum ? "at least " : ""}${formatAmount(costs.first_year_total, costs.currency)}`,
    ],
  ];
  for (const [k, v] of rows) {
    const row = el("div", k === "First year" ? "r-total" : undefined);
    row.append(el("dt", undefined, k), el("dd", undefined, v));
    dl.append(row);
  }
  root.append(dl);
  if (costs.first_year_breakdown) root.append(el("p", "muted r-small", costs.first_year_breakdown));

  $("#sr-verdict").textContent = `${stamp.text}: ${s.title}. ${stamp.line}`;
}

function reasonItem(r: Reason): HTMLLIElement {
  const li = el("li", `sev-${r.severity}`);
  const tag = r.severity === "block" ? "Block" : r.severity === "ask" ? "Ask" : "Note";
  li.append(el("span", `r-sev r-sev-${r.severity}`, tag), el("span", "r-msg", r.message));
  if (r.evidence) {
    const q = el("q", "r-quote");
    q.append(el("span", r.severity === "block" ? "hl hl-block" : "hl", r.evidence));
    li.append(q);
  }
  return li;
}

function matchingPreset(): PresetId | null {
  const keys = ["monthly_budget_usd", "allow_subscriptions", "max_commitment_months", "block_if_early_termination_fee"] as const;
  for (const id of Object.keys(PRESETS) as PresetId[]) {
    if (keys.every((k) => PRESETS[id][k] === state.rules[k])) return id;
  }
  return null;
}

function syncControls() {
  const r = state.rules;
  const budget = $<HTMLInputElement>("#budget");
  budget.value = String(r.monthly_budget_usd);
  $("#budget-out").textContent = `$${r.monthly_budget_usd}`;
  budget.setAttribute("aria-valuetext", `$${r.monthly_budget_usd} a month`);
  for (const i of document.querySelectorAll<HTMLInputElement>('input[name="subs"]')) i.checked = i.value === r.allow_subscriptions;
  for (const i of document.querySelectorAll<HTMLInputElement>('input[name="commit"]'))
    i.checked = Number(i.value) === r.max_commitment_months;
  $<HTMLInputElement>("#etf").checked = r.block_if_early_termination_fee;
  const active = matchingPreset();
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-preset]"))
    b.setAttribute("aria-pressed", String(b.dataset.preset === active));
  for (const i of document.querySelectorAll<HTMLInputElement>('input[name="page"]')) i.checked = i.value === state.page;
}

function render() {
  syncControls();
  const s = SAVED_EXTRACTIONS.find((x) => x.id === state.page);
  if (s) {
    renderReceipt(s);
    $("#intent").textContent = `“${s.intent}”`;
  }
}

function buildPagePicker() {
  const box = $("#pages");
  for (const p of PAGES) {
    const s = SAVED_EXTRACTIONS.find((x) => x.id === p.id);
    if (!s) continue;
    const label = el("label", "choice page-choice");
    const input = el("input");
    input.type = "radio";
    input.name = "page";
    input.value = p.id;
    const text = el("span", "choice-text");
    text.append(el("strong", undefined, p.label));
    const site = siteOf(s.sourceUrl);
    if (site) text.append(el("span", "choice-sub", site));
    label.append(input, text);
    box.append(label);
  }
}

function wire() {
  document.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === "page") state.page = t.value;
    else if (t.name === "subs") state.rules = { ...state.rules, allow_subscriptions: t.value as Rules["allow_subscriptions"] };
    else if (t.name === "commit") state.rules = { ...state.rules, max_commitment_months: Number(t.value) };
    else if (t.id === "etf") state.rules = { ...state.rules, block_if_early_termination_fee: t.checked };
    else return;
    render();
  });
  $("#budget").addEventListener("input", (e) => {
    state.rules = { ...state.rules, monthly_budget_usd: Number((e.target as HTMLInputElement).value) };
    render();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
    b.addEventListener("click", () => {
      state.rules = { ...PRESETS[b.dataset.preset as PresetId] };
      render();
    });
  }
}

buildPagePicker();
wire();
render();
