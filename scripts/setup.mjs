#!/usr/bin/env node
// npm run setup — Node check, dependencies, Fireworks key (.env.local, 0600), key check,
// production build, optional `claude mcp add`, next steps.
//
// Non-interactive: set FIREWORKS_API_KEY in the environment (CI=1 or no TTY never prompts).
// Flags: --skip-install, --skip-build (used by tests).
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { chmod } from "node:fs/promises";
import path from "node:path";
import {
  ENV_FILE, KEY_URL, MIN_NODE_MAJOR, ROOT, ask, bad, bold, claudeAddArgs, claudeAddCommand, confirm,
  dim, hasClaudeCli, hasDeps, interactive, nodeOk, ok, readEnvValue, runNpm,
  verifyKey, warn, writeKey,
} from "./lib.mjs";

const argv = new Set(process.argv.slice(2));
const tty = interactive();
const isWin = process.platform === "win32";

function step(n, title) {
  console.log(`\n${bold(`${n}. ${title}`)}`);
}

async function main() {
  console.log(bold("Guardrail setup") + dim(`  (${ROOT})`));

  step(1, "Node.js");
  if (!nodeOk()) {
    bad(`Node.js ${process.versions.node} is too old. Guardrail needs Node ${MIN_NODE_MAJOR} or newer.`);
    console.log("  Fix: install the current LTS from https://nodejs.org (or `nvm install 22`), then run `npm run setup` again.");
    process.exit(1);
  }
  ok(`Node.js ${process.versions.node}`);

  step(2, "Dependencies");
  if (argv.has("--skip-install")) {
    warn("Skipped (--skip-install).");
  } else if (hasDeps() && upToDate()) {
    ok("Already installed.");
  } else {
    console.log(dim("  npm ci (about a minute the first time)…"));
    if (runNpm(["ci", "--no-audit", "--no-fund"]) !== 0) {
      bad("npm ci failed (see above).");
      console.log("  Fix: check your network, delete node_modules and run `npm run setup` again.");
      process.exit(1);
    }
    ok("Installed.");
  }

  step(3, "Fireworks API key");
  const haveKey = await configureKey();

  step(4, "Production build");
  if (argv.has("--skip-build")) {
    warn("Skipped (--skip-build).");
  } else {
    console.log(dim("  npm run build (about a minute)…"));
    if (runNpm(["run", "build"]) !== 0) {
      bad("The build failed (see above).");
      console.log("  Fix: run `npm run doctor`; if it still fails, open an issue with the output.");
      process.exit(1);
    }
    ok("Built.");
  }

  step(5, "Connect Claude Code (optional)");
  await offerClaude();

  console.log(`\n${bold("Done. Next:")}`);
  console.log(`  1. ${bold("npm start")}  ${dim("(serves Guardrail on http://localhost:3000)")}`);
  console.log(`  2. Open ${bold("http://localhost:3000")}, pick an example and press ${bold("Check")}.`);
  console.log(`  3. Connect an agent or the Chrome extension: see ${bold("INSTALL.md")} or the app's Connect page.`);
  if (!haveKey) console.log(`\n${dim("No key yet: the app runs, but checks need one. Run `npm run setup` again to add it.")}`);
  console.log(dim("Something wrong? `npm run doctor` checks everything and says how to fix it."));
}

function upToDate() {
  try {
    const installed = statSync(path.join(ROOT, "node_modules", ".package-lock.json")).mtimeMs;
    return installed >= statSync(path.join(ROOT, "package-lock.json")).mtimeMs;
  } catch {
    return false;
  }
}

async function configureKey() {
  const envKey = process.env.FIREWORKS_API_KEY?.trim() ?? "";
  let fileKey = "";
  try {
    fileKey = readEnvValue(readFileSync(ENV_FILE, "utf8"), "FIREWORKS_API_KEY");
  } catch {
    /* no .env.local yet */
  }

  if (fileKey) await tighten();

  let key = "";
  if (envKey) {
    if (fileKey && fileKey !== envKey) {
      if (tty && (await confirm(".env.local already has a different key. Replace it with FIREWORKS_API_KEY from the environment?"))) {
        key = envKey;
      } else {
        ok("Kept the key already in .env.local (FIREWORKS_API_KEY in the environment overrides it while set).");
        return check(fileKey, false);
      }
    } else {
      key = envKey;
    }
  } else if (fileKey) {
    if (tty && !(await check(fileKey, true))) {
      if (await confirm("Replace the key in .env.local?")) return promptKey();
      return false;
    }
    if (!tty) return check(fileKey, false);
    return true;
  } else if (tty) {
    return promptKey();
  } else {
    warn("No key found and no terminal to ask in. Set FIREWORKS_API_KEY and run `npm run setup` again.");
    console.log(`  Create a key at ${KEY_URL}`);
    return false;
  }

  if (key !== fileKey) {
    await writeKey(key);
    ok("Saved the key to .env.local (readable only by you).");
  } else {
    ok("The key is already in .env.local.");
  }
  return check(key, false);
}

/** An existing .env.local holds a key: make it readable only by its owner. */
async function tighten() {
  if (process.platform === "win32") return;
  try {
    if ((statSync(ENV_FILE).mode & 0o077) === 0) return;
    await chmod(ENV_FILE, 0o600);
    ok(".env.local was readable by other users; it is now readable only by you (chmod 600).");
  } catch {
    warn("Couldn't restrict .env.local to your user. Run: chmod 600 .env.local");
  }
}

async function promptKey() {
  console.log(`  Guardrail reads pricing pages with a Fireworks model. Create a key at:\n  ${bold(KEY_URL)}`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const key = await ask("  Paste your key (hidden, Enter to skip): ", { hidden: true });
    if (!key) {
      warn("Skipped. The app runs without a key, but checks need one.");
      return false;
    }
    const result = await verifyKey(key);
    if (result === "rejected") {
      bad("Fireworks rejected that key. Check you copied all of it.");
      continue;
    }
    await writeKey(key);
    ok("Saved the key to .env.local (readable only by you).");
    report(result);
    return true;
  }
  return false;
}

async function check(key, quiet) {
  const result = await verifyKey(key);
  if (!quiet || result !== "accepted") report(result);
  return result !== "rejected";
}

function report(result) {
  if (result === "accepted") ok("Fireworks accepted the key.");
  else if (result === "rejected") bad(`Fireworks rejected the key. Create a new one at ${KEY_URL} and run \`npm run setup\` again.`);
  else if (result === "skipped") warn("Didn't check the key with Fireworks (GUARDRAIL_SKIP_KEY_CHECK=1).");
  else warn("Couldn't reach Fireworks to check the key (offline?). It was kept; `npm run doctor` re-checks it.");
}

async function offerClaude() {
  const cmd = claudeAddCommand();
  console.log(`  This registers the Guardrail MCP server with Claude Code:\n  ${bold(cmd)}`);
  if (!tty) {
    console.log(dim("  Not run (no terminal to confirm in). Paste it yourself if you want it."));
    return;
  }
  if (!hasClaudeCli()) {
    console.log(dim("  The `claude` command isn't installed here, so nothing was run. See INSTALL.md for Claude Desktop."));
    return;
  }
  if (!(await confirm("  Run it now?"))) {
    console.log(dim("  Not run."));
    return;
  }
  const args = claudeAddArgs();
  const r = isWin
    ? spawnSync(cmd, { stdio: "inherit", shell: true })
    : spawnSync("claude", args, { stdio: "inherit" });
  if (r.status === 0) ok("Added. Restart Claude Code, then ask it to check a purchase.");
  else warn("`claude mcp add` failed (see above). If guardrail is already registered: `claude mcp remove guardrail`, then try again.");
}

main().catch((err) => {
  if (err?.message === "cancelled") process.exit(130);
  console.error(err);
  process.exit(1);
});
