import { promises as fs } from "fs";
import path from "path";
import { RulesSchema, type Rules } from "./types";

const ROOT = process.cwd();
const RULES_PATH = path.join(ROOT, "rules.json");
const LOG_PATH = path.join(ROOT, "data", "purchase_log.json");

export const DEFAULT_RULES: Rules = {
  monthly_budget_usd: 100,
  allow_subscriptions: "ask",
  max_commitment_months: 1,
  block_if_early_termination_fee: true,
  max_added_fees_percent: 10,
  require_trial_reminder: true,
};

export async function loadRules(): Promise<Rules> {
  try {
    const raw = JSON.parse(await fs.readFile(RULES_PATH, "utf8"));
    return RulesSchema.parse(raw);
  } catch {
    await saveRules(DEFAULT_RULES);
    return DEFAULT_RULES;
  }
}

export async function saveRules(rules: Rules): Promise<void> {
  await fs.writeFile(RULES_PATH, JSON.stringify(rules, null, 2) + "\n");
}

export async function updateRule(name: string, value: unknown): Promise<Rules> {
  const rules = await loadRules();
  const updated = RulesSchema.parse({ ...rules, [name]: value });
  await saveRules(updated);
  return updated;
}

export type PurchaseLogEntry = {
  timestamp: string;
  decision: string;
  url?: string;
  intent?: string;
  price_today?: number | null;
  recurring_price?: number | null;
};

/**
 * Append-only log of checks. Deliberately minimal: we never persist page
 * content or evidence text — only what was checked and the verdict.
 */
export async function logPurchase(entry: PurchaseLogEntry): Promise<void> {
  await fs.mkdir(path.dirname(LOG_PATH), { recursive: true });
  let log: PurchaseLogEntry[] = [];
  try {
    log = JSON.parse(await fs.readFile(LOG_PATH, "utf8"));
  } catch {
    /* first entry */
  }
  log.push(entry);
  await fs.writeFile(LOG_PATH, JSON.stringify(log.slice(-200), null, 2) + "\n");
}

export async function readPurchaseLog(): Promise<PurchaseLogEntry[]> {
  try {
    return JSON.parse(await fs.readFile(LOG_PATH, "utf8"));
  } catch {
    return [];
  }
}
