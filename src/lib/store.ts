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
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + "\n");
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

export async function loadRules(): Promise<Rules> {
  try {
    const raw = JSON.parse(await fs.readFile(rulesPath(), "utf8"));
    return RulesSchema.parse(raw);
  } catch {
    return loadDefaultRules();
  }
}

export async function saveRules(rules: Rules): Promise<Rules> {
  const valid = RulesSchema.parse(rules);
  await exclusive(rulesPath(), () => writeJsonAtomic(rulesPath(), valid));
  return valid;
}

export async function resetRules(): Promise<Rules> {
  return saveRules(await loadDefaultRules());
}

export const RULE_NAMES = Object.keys(DEFAULT_RULES) as (keyof Rules)[];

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
  if (!parsed.success) {
    throw new GuardrailError(
      "bad_input",
      `Invalid value for ${name}: ${parsed.error.issues[0]?.message ?? "rejected"}.`
    );
  }
  const key = name as keyof Rules;
  if (opts.stricterOnly && !isStricterOrEqual(key, rules[key], parsed.data[key])) {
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
  await writeJsonAtomic(logPath(), log.slice(-MAX_LOG_ENTRIES));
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
    });
    await appendUnlocked(full);
    return full;
  });
}
