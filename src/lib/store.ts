import { randomUUID } from "crypto";
import { isStricterOrEqual } from "./rules-engine";
import { promises as fs } from "fs";
import path from "path";
import { z } from "zod";
import { GuardrailError } from "./errors";
import { RulesSchema, type CheckSource, type Decision, type Rules } from "./types";

/**
 * Where rules.json and data/ live. The MCP server sets GUARDRAIL_HOME to the
 * repo folder so it shares state with the web app whatever its working
 * directory; Next.js and scripts run from the repo folder.
 */
export function guardrailHome(): string {
  return process.env.GUARDRAIL_HOME ?? process.cwd();
}
/** Read-only defaults, tracked in git. */
const defaultRulesPath = () => path.join(guardrailHome(), "rules.json");
/** The user's saved rules (gitignored, so demo edits never dirty the repo). */
const rulesPath = () => path.join(guardrailHome(), "data", "rules.json");
const logPath = () => path.join(guardrailHome(), "data", "activity_log.json");

export const MAX_LOG_ENTRIES = 500;

export const DEFAULT_RULES: Rules = {
  monthly_budget_usd: 100,
  allow_subscriptions: "ask",
  max_commitment_months: 1,
  block_if_early_termination_fee: true,
  max_added_fees_percent: 10,
  require_trial_reminder: true,
};

/** Write via a temp file + rename so a crash never leaves half a JSON file. */
async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  // Owner-only, like the owner token: rules and the activity log are private.
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  await fs.chmod(tmp, 0o600);
  await fs.rename(tmp, file);
}

/** Serialise read-modify-write cycles within this process. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

const LOCK_WAIT_MS = 3_000;
const LOCK_STALE_MS = 10_000;

/**
 * Cross-process lock (the web server and the MCP server share data/): an
 * exclusive-create lock file next to the target, with a short retry and
 * stale-lock recovery if a process died holding it.
 */
async function withFileLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      const handle = await fs.open(lock, "wx");
      await handle.close();
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const stat = await fs.stat(lock).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
        await fs.rm(lock, { force: true });
        continue;
      }
      if (Date.now() > deadline) {
        throw new GuardrailError("busy", "Guardrail's data files are busy. Try again in a moment.");
      }
      await new Promise((r) => setTimeout(r, 20 + Math.random() * 30));
    }
  }
  try {
    return await fn();
  } finally {
    await fs.rm(lock, { force: true });
  }
}

/** Serialised in-process and locked across processes. */
const exclusive = <T>(file: string, fn: () => Promise<T>) =>
  serial(() => withFileLock(file, fn));

/** Defaults from the tracked rules.json, falling back to the built-in set. */
export async function loadDefaultRules(): Promise<Rules> {
  try {
    return RulesSchema.parse(JSON.parse(await fs.readFile(defaultRulesPath(), "utf8")));
  } catch {
    return { ...DEFAULT_RULES };
  }
}

export const RULES_UNREADABLE_MESSAGE =
  "Your saved rules can't be read (data/rules.json is damaged or invalid), so Guardrail won't guess them. Fix the file, or move it aside to go back to the default rules.";

/**
 * The user's saved rules. A missing file means the defaults; a file that
 * exists but can't be parsed or validated is an error, never a silent
 * fallback (that could quietly loosen the user's rules).
 */
export async function loadRules(): Promise<Rules> {
  let text: string;
  try {
    text = await fs.readFile(rulesPath(), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return loadDefaultRules();
    throw new GuardrailError("rules_unreadable", RULES_UNREADABLE_MESSAGE);
  }
  try {
    return RulesSchema.parse(JSON.parse(text));
  } catch {
    throw new GuardrailError("rules_unreadable", RULES_UNREADABLE_MESSAGE);
  }
}

export function isRulesUnreadable(err: unknown): boolean {
  return err instanceof GuardrailError && err.code === "rules_unreadable";
}

/**
 * Saved rules for a write: a damaged file is copied to rules.json.bak first
 * and the write starts from the defaults. Call under the rules lock.
 */
async function loadRulesForWrite(): Promise<Rules> {
  try {
    return await loadRules();
  } catch (err) {
    if (!isRulesUnreadable(err)) throw err;
    await fs.copyFile(rulesPath(), `${rulesPath()}.bak`);
    return loadDefaultRules();
  }
}

export async function saveRules(rules: Rules): Promise<Rules> {
  const valid = RulesSchema.parse(rules);
  await exclusive(rulesPath(), async () => {
    await loadRulesForWrite();
    await writeJsonAtomic(rulesPath(), valid);
  });
  return valid;
}

/**
 * Back to the defaults. Store lists and the agent pause are kept: they are the
 * user's own lists, not thresholds, and dropping the pause would loosen it.
 */
/**
 * Back to a clean state: the default rules, agents not paused, and no blocked
 * stores, trusted stores or monthly total. Owner-only: the API route checks
 * the owner, and the MCP server never offers it (agents can only tighten).
 */
export async function resetRules(): Promise<Rules> {
  const defaults = await loadDefaultRules();
  return exclusive(rulesPath(), async () => {
    // Reads (and backs up a broken file as .bak) before overwriting.
    await loadRulesForWrite();
    const {
      blocked_stores: _b,
      trusted_stores: _t,
      agent_purchases_paused: _p,
      monthly_total_usd: _m,
      ...clean
    } = defaults;
    const next = RulesSchema.parse(clean);
    await writeJsonAtomic(rulesPath(), next);
    return next;
  });
}

/**
 * Read-modify-write the saved rules under the lock, so a store added from the
 * Activity page and an agent's pause can't overwrite each other.
 */
export async function mutateRules(fn: (current: Rules) => Rules): Promise<Rules> {
  return exclusive(rulesPath(), async () => {
    const next = RulesSchema.parse(fn(await loadRulesForWrite()));
    await writeJsonAtomic(rulesPath(), next);
    return next;
  });
}

/** Spending-control rules: optional in saved files, absent = off / empty. */
export const CONTROL_RULE_NAMES = [
  "monthly_total_usd",
  "blocked_stores",
  "trusted_stores",
  "agent_purchases_paused",
] as const;

export const RULE_NAMES = [...Object.keys(DEFAULT_RULES), ...CONTROL_RULE_NAMES] as (keyof Rules)[];

/**
 * isStricterOrEqual for every rule, the spending controls included: a lower
 * (or newly set) monthly total, more blocked stores, fewer trusted stores and
 * pausing are stricter; the reverse loosens.
 */
export function isStricterOrEqualRule<K extends keyof Rules>(name: K, before: Rules[K], after: Rules[K]): boolean {
  switch (name) {
    case "monthly_total_usd": {
      const b = (before as number | null | undefined) ?? null;
      const a = (after as number | null | undefined) ?? null;
      if (a === null) return b === null;
      return b === null || a <= b;
    }
    case "blocked_stores": {
      const a = new Set((after as string[] | undefined) ?? []);
      return ((before as string[] | undefined) ?? []).every((d) => a.has(d));
    }
    case "trusted_stores": {
      const b = new Set((before as string[] | undefined) ?? []);
      return ((after as string[] | undefined) ?? []).every((d) => b.has(d));
    }
    case "agent_purchases_paused":
      return Boolean(after) || !before;
    default:
      return isStricterOrEqual(name, before, after);
  }
}

/** True when every rule in `after` is as strict as in `before` (absent controls count as off/empty). */
export function onlyTightens(before: Rules, after: Rules): boolean {
  return RULE_NAMES.every((k) => isStricterOrEqualRule(k, before[k], after[k]));
}

/**
 * Change one rule. With `stricterOnly` (used for AI agents over MCP) a change
 * that would loosen the rule is refused: only the user may loosen their rules.
 */
export async function updateRule(
  name: string,
  value: unknown,
  opts: { stricterOnly?: boolean } = {}
): Promise<Rules> {
  if (!RULE_NAMES.includes(name as keyof Rules)) {
    throw new GuardrailError(
      "bad_input",
      `Unknown rule "${name}". Valid rules: ${RULE_NAMES.join(", ")}.`
    );
  }
  const rules = await loadRules();
  const parsed = RulesSchema.safeParse({ ...rules, [name]: value });
  // (Store lists go through the add/remove endpoints, which normalise domains.)
  if (!parsed.success) {
    throw new GuardrailError(
      "bad_input",
      `Invalid value for ${name}: ${parsed.error.issues[0]?.message ?? "rejected"}.`
    );
  }
  const key = name as keyof Rules;
  if (opts.stricterOnly && !isStricterOrEqualRule(key, rules[key], parsed.data[key])) {
    throw new GuardrailError(
      "forbidden",
      `Agents can only make rules stricter. Changing ${name} from ${JSON.stringify(rules[key])} to ${JSON.stringify(parsed.data[key])} would loosen it, so ask the user to change it themselves on the Rules page (http://localhost:3000/rules).`
    );
  }
  return saveRules(parsed.data);
}

export const LogEntrySchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  kind: z.enum(["check", "override"]),
  source: z.enum(["web", "extension", "mcp", "demo"]),
  decision: z.enum(["ALLOW", "ASK", "BLOCK"]),
  site: z.string().nullable(),
  url: z.string().nullable(),
  intent: z.string().nullable(),
  price_today: z.number().nullable(),
  recurring_price: z.number().nullable(),
  billing_period: z.string().nullable(),
  /** ISO currency of the prices; absent on entries written before currencies were tracked (USD). */
  currency: z.string().nullable().optional(),
  top_reason: z.string().nullable(),
  latency_ms: z.number().nullable(),
  model: z.string().nullable(),
  /** For overrides: the id of the check the user approved anyway. */
  override_of: z.string().nullable(),
  /** Checks only: when the user said "I bought this" (ISO time); absent/null = not confirmed. */
  purchased_at: z.string().nullable().optional(),
  /** Checks only: when the user chose "Don't buy" (ISO time); absent/null = undecided. */
  declined_at: z.string().nullable().optional(),
  /** Checks only: model cost from list prices; absent on older entries, null when a price was unknown. */
  cost: z
    .object({
      input_tokens: z.number(),
      cached_tokens: z.number(),
      output_tokens: z.number(),
      usd: z.number(),
      compare: z.object({ label: z.string(), usd: z.number() }),
    })
    .nullable()
    .optional(),
});
export type LogEntry = z.infer<typeof LogEntrySchema>;

export type NewLogEntry = Omit<LogEntry, "id" | "timestamp"> & {
  source: CheckSource;
  decision: Decision;
};

/**
 * The activity log stores only what was checked and the verdict — never page
 * content or evidence quotes.
 */
export async function readLog(): Promise<LogEntry[]> {
  try {
    const raw = JSON.parse(await fs.readFile(logPath(), "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((e) => {
      const p = LogEntrySchema.safeParse(e);
      return p.success ? [p.data] : [];
    });
  } catch {
    return [];
  }
}

function newEntry(entry: NewLogEntry): LogEntry {
  return { ...entry, id: randomUUID(), timestamp: new Date().toISOString() };
}

async function appendUnlocked(full: LogEntry): Promise<void> {
  const log = await readLog();
  log.push(full);
  await writeJsonAtomic(logPath(), trimLog(log));
}

/** Confirmed purchases this recent are kept past the size cap: the monthly total and "bought before" need them. */
const KEEP_CONFIRMED_DAYS = 62;

/**
 * Keep the newest MAX_LOG_ENTRIES entries, but never drop a purchase confirmed
 * in the last KEEP_CONFIRMED_DAYS days (older entries go first instead).
 */
export function trimLog(log: LogEntry[], now = new Date()): LogEntry[] {
  if (log.length <= MAX_LOG_ENTRIES) return log;
  const cutoff = now.getTime() - KEEP_CONFIRMED_DAYS * 86_400_000;
  const keep = (e: LogEntry) => Boolean(e.purchased_at && Date.parse(e.purchased_at) >= cutoff);
  let excess = log.length - MAX_LOG_ENTRIES;
  return log.filter((e) => {
    if (excess > 0 && !keep(e)) {
      excess--;
      return false;
    }
    return true;
  });
}

/**
 * "I bought this" (bought = true) or undo (false) on a check. Only the user
 * may do this (the API route enforces it); it records nothing but the time.
 */
export async function markPurchased(checkId: string, bought: boolean, now = new Date()): Promise<LogEntry> {
  return exclusive(logPath(), async () => {
    const log = await readLog();
    const i = log.findIndex((e) => e.id === checkId && e.kind === "check");
    if (i === -1) {
      throw new GuardrailError("bad_input", "That check isn't in the activity log any more.");
    }
    const entry = log[i];
    if (bought && entry.purchased_at) return entry;
    // Buying clears an earlier "Don't buy" on the same check.
    const next: LogEntry = bought
      ? { ...entry, purchased_at: now.toISOString(), declined_at: null }
      : { ...entry, purchased_at: null };
    log[i] = next;
    await writeJsonAtomic(logPath(), log);
    return next;
  });
}

export async function appendLog(entry: NewLogEntry): Promise<LogEntry> {
  const full = newEntry(entry);
  await exclusive(logPath(), () => appendUnlocked(full));
  return full;
}

export async function clearLog(): Promise<void> {
  await exclusive(logPath(), () => writeJsonAtomic(logPath(), []));
}

/** Record that the user chose to go ahead despite an ASK/BLOCK verdict. */
export async function approveOverride(
  checkId: string,
  source: CheckSource
): Promise<LogEntry> {
  return exclusive(logPath(), async () => {
    const log = await readLog();
    const check = log.find((e) => e.id === checkId && e.kind === "check");
    if (!check) {
      throw new GuardrailError(
        "bad_input",
        "That check isn't in the activity log any more, so it can't be approved."
      );
    }
    if (check.decision === "ALLOW") {
      throw new GuardrailError("bad_input", "This purchase was already allowed.");
    }
    const existing = log.find((e) => e.kind === "override" && e.override_of === checkId);
    if (existing) return existing;
    const full = newEntry({
      ...check,
      kind: "override",
      source,
      override_of: checkId,
      latency_ms: null,
      purchased_at: null,
    });
    await appendUnlocked(full);
    return full;
  });
}

/**
 * "Don't buy" (declined = true) or undo (false) on a check. Only the user may
 * do this (the API route enforces it); it records nothing but the time.
 * Declining clears an earlier "I bought this" on the same check.
 */
export async function markDeclined(checkId: string, declined: boolean, now = new Date()): Promise<LogEntry> {
  return exclusive(logPath(), async () => {
    const log = await readLog();
    const i = log.findIndex((e) => e.id === checkId && e.kind === "check");
    if (i === -1) {
      throw new GuardrailError("bad_input", "That check isn't in the activity log any more.");
    }
    const entry = log[i];
    if (declined && entry.declined_at) return entry;
    const next: LogEntry = declined
      ? { ...entry, declined_at: now.toISOString(), purchased_at: null }
      : { ...entry, declined_at: null };
    log[i] = next;
    await writeJsonAtomic(logPath(), log);
    return next;
  });
}
