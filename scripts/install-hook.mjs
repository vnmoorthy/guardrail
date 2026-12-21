#!/usr/bin/env node
/**
 * Guardrail Enforce installer — adds the PreToolUse hook to Claude Code settings.
 *
 * Usage:
 *   node scripts/install-hook.mjs [--project | --user] [--print] [--uninstall]
 *
 *   --project    write <cwd>/.claude/settings.json (default)
 *   --user       write ~/.claude/settings.json
 *   --print      show the exact resulting settings.json change, write nothing
 *   --uninstall  remove the Guardrail hook (other hooks are left untouched)
 *
 * Always shows the change and asks y/N before writing, and backs up the
 * existing settings.json first. Other hooks and settings are preserved.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK_PATH = path.resolve(HERE, "..", "hooks", "guardrail-gate.mjs");
const HOOK_COMMAND = `node "${HOOK_PATH}"`;
// Bash, or any browser-control / computer-use tool name (case variants covered).
const MATCHER = "Bash|.*([Bb]rowser|[Cc]hrome|[Pp]laywright|[Pp]uppeteer|[Cc]omputer).*";
const HOOK_MARKER = "guardrail-gate.mjs";

function usage() {
  console.log(
    [
      "Usage: node scripts/install-hook.mjs [--project | --user] [--print] [--uninstall]",
      "",
      "  --project    use <current folder>/.claude/settings.json (default)",
      "  --user       use ~/.claude/settings.json",
      "  --print      show the exact settings.json change and exit without writing",
      "  --uninstall  remove the Guardrail hook (other hooks are kept)",
    ].join("\n")
  );
}

function parseArgs(argv) {
  const opts = { scope: "project", print: false, uninstall: false, help: false };
  for (const arg of argv) {
    if (arg === "--project") opts.scope = "project";
    else if (arg === "--user") opts.scope = "user";
    else if (arg === "--print") opts.print = true;
    else if (arg === "--uninstall") opts.uninstall = true;
    else if (arg === "-h" || arg === "--help") opts.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  return opts;
}

const isOurHandler = (h) => h && typeof h === "object" && typeof h.command === "string" && h.command.includes(HOOK_MARKER);

function hasOurHook(settings) {
  const pre = settings?.hooks?.PreToolUse;
  return Array.isArray(pre) && pre.some((g) => Array.isArray(g?.hooks) && g.hooks.some(isOurHandler));
}

function withHook(settings) {
  const next = structuredClone(settings);
  next.hooks = next.hooks && typeof next.hooks === "object" ? next.hooks : {};
  const pre = Array.isArray(next.hooks.PreToolUse) ? next.hooks.PreToolUse : [];
  pre.push({ matcher: MATCHER, hooks: [{ type: "command", command: HOOK_COMMAND }] });
  next.hooks.PreToolUse = pre;
  return next;
}

function withoutHook(settings) {
  const next = structuredClone(settings);
  if (!next.hooks || !Array.isArray(next.hooks.PreToolUse)) return { next, removed: false };
  let removed = false;
  const groups = [];
  for (const group of next.hooks.PreToolUse) {
    const handlers = Array.isArray(group?.hooks) ? group.hooks : [];
    const kept = handlers.filter((h) => {
      if (isOurHandler(h)) {
        removed = true;
        return false;
      }
      return true;
    });
    if (handlers.length > 0 && kept.length === 0) continue; // drop the group we emptied
    groups.push(kept.length === handlers.length ? group : { ...group, hooks: kept });
  }
  if (groups.length === 0) delete next.hooks.PreToolUse;
  else next.hooks.PreToolUse = groups;
  if (Object.keys(next.hooks).length === 0) delete next.hooks;
  return { next, removed };
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let settled = false;
    const done = (answer) => {
      if (settled) return;
      settled = true;
      rl.close();
      resolve(answer);
    };
    rl.on("close", () => done(""));
    rl.question(question, (answer) => done(answer));
  });
}

function backupPath(file) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  let candidate = `${file}.bak-${stamp}`;
  let n = 1;
  while (fs.existsSync(candidate)) candidate = `${file}.bak-${stamp}-${n++}`;
  return candidate;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    usage();
    process.exit(1);
  }
  if (opts.help) {
    usage();
    return;
  }

  const target =
    opts.scope === "user"
      ? path.join(os.homedir(), ".claude", "settings.json")
      : path.join(process.cwd(), ".claude", "settings.json");

  let existing = {};
  let exists = false;
  if (fs.existsSync(target)) {
    exists = true;
    try {
      const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
      existing = parsed;
    } catch (err) {
      console.error(`Cannot read ${target}: ${err instanceof Error ? err.message : String(err)}`);
      console.error("Leaving it untouched. Fix or move the file, then run this again.");
      process.exit(1);
    }
  }

  let next;
  let changed;
  if (opts.uninstall) {
    if (!exists) {
      console.log(`No settings file at ${target} — nothing to remove.`);
      return;
    }
    const result = withoutHook(existing);
    next = result.next;
    changed = result.removed;
    if (!changed) {
      console.log(`No Guardrail hook found in ${target} — nothing to remove.`);
      return;
    }
  } else {
    if (hasOurHook(existing)) {
      console.log(`The Guardrail hook is already installed in ${target} — nothing to change.`);
      return;
    }
    next = withHook(existing);
    changed = true;
  }

  console.log(`${opts.uninstall ? "Remove the Guardrail hook from" : "Add the Guardrail hook to"}: ${target}`);
  if (!opts.uninstall) {
    console.log("New hooks.PreToolUse entry:");
    console.log(
      JSON.stringify({ matcher: MATCHER, hooks: [{ type: "command", command: HOOK_COMMAND }] }, null, 2)
    );
    console.log("");
  }
  console.log(`Resulting ${target}:`);
  console.log(JSON.stringify(next, null, 2));

  if (opts.print) return;

  const answer = (await ask(`\n${opts.uninstall ? "Remove" : "Write"} this change? [y/N] `)).trim().toLowerCase();
  if (answer !== "y" && answer !== "yes") {
    console.log("Cancelled. Nothing changed.");
    return;
  }

  if (exists) {
    const bak = backupPath(target);
    fs.copyFileSync(target, bak);
    console.log(`Backed up ${target} to ${bak}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  fs.renameSync(tmp, target);
  console.log(opts.uninstall ? `Removed the Guardrail hook from ${target}.` : `Installed the Guardrail hook in ${target}.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
