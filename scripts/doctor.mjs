#!/usr/bin/env node
// npm run doctor — plain-language checks with a fix for each failure. Never prints the key.
// Flags: --offline (skip the Fireworks key check).
import { promises as fs, statSync } from "node:fs";
import path from "node:path";
import {
  ENV_FILE, KEY_URL, MIN_NODE_MAJOR, ROOT, bad, bold, claudeAddCommand, dim, findKey, guardrailAt,
  hasBuild, hasDeps, mcpStarts, nodeOk, ok, portFree, verifyKey, wantedPort, warn,
} from "./lib.mjs";

const offline = process.argv.includes("--offline");
let failures = 0;
const fail = (msg, fix) => {
  failures++;
  bad(msg);
  console.log(`  ${bold("Fix:")} ${fix}`);
};

console.log(bold("Guardrail doctor") + dim(`  (${ROOT})\n`));

// Node
if (nodeOk()) ok(`Node.js ${process.versions.node}`);
else fail(`Node.js ${process.versions.node} is too old (need ${MIN_NODE_MAJOR}+).`, "install the LTS from https://nodejs.org, then npm run setup.");

// Dependencies
const deps = hasDeps();
if (deps) ok("Dependencies installed");
else fail("Dependencies aren't installed.", "npm run setup (or npm ci).");

// Build
if (hasBuild()) ok("Production build present (.next)");
else fail("No production build, so npm start can't serve the app.", "npm run build (npm run dev works without one).");

// Key
const { key, source } = findKey();
if (!key) {
  fail("No Fireworks API key (FIREWORKS_API_KEY).", `npm run setup, or put FIREWORKS_API_KEY=… in .env.local. Create a key at ${KEY_URL}`);
} else {
  ok(`API key found (${source})`);
  if (source === ".env.local" && process.platform !== "win32") {
    const mode = statSync(ENV_FILE).mode & 0o777;
    if (mode & 0o077) {
      fail(`.env.local can be read by other users (mode ${mode.toString(8)}).`, "chmod 600 .env.local");
    }
  }
  if (offline) {
    warn("Skipped checking the key with Fireworks (--offline).");
  } else {
    const r = await verifyKey(key);
    if (r === "accepted") ok("Fireworks accepted the key");
    else if (r === "rejected") fail("Fireworks rejected the key.", `create a new key at ${KEY_URL} and run npm run setup.`);
    else if (r === "skipped") warn("Skipped checking the key with Fireworks (GUARDRAIL_SKIP_KEY_CHECK=1).");
    else warn("Couldn't reach Fireworks to check the key (offline or blocked?). Checks need network access.");
  }
}

// Port
const port = wantedPort();
if (await portFree(port)) {
  ok(`Port ${port} is free for npm start`);
} else {
  const running = await guardrailAt(port);
  if (running) {
    ok(`Guardrail is running at http://localhost:${port}${running.keyConfigured ? "" : " (it reports no key — restart it after adding one)"}`);
  } else {
    fail(`Port ${port} is used by another program.`, `stop it, or run on another port: PORT=${port + 1} npm start`);
  }
}

// MCP server
if (deps) {
  const mcp = await mcpStarts();
  if (mcp.ok) ok("MCP server starts and answers");
  else fail(`The MCP server didn't start: ${mcp.detail}`, "npm ci, then npm run mcp:smoke for details.");
} else {
  warn("Skipped the MCP server check (dependencies missing).");
}

// Data folder
try {
  const dir = path.join(ROOT, "data");
  await fs.mkdir(dir, { recursive: true });
  const probe = path.join(dir, `.doctor-${process.pid}`);
  await fs.writeFile(probe, "ok");
  await fs.rm(probe);
  ok("Data folder is writable (data/)");
} catch (err) {
  fail(`Can't write to data/ (${err.code ?? err.message}).`, "make sure you own the Guardrail folder: check its permissions, or move the folder somewhere under your home directory.");
}

console.log(
  failures
    ? `\n${failures} problem${failures > 1 ? "s" : ""} found. Fix ${failures > 1 ? "them" : "it"} and run npm run doctor again.`
    : `\nAll good. Connect Claude Code with:\n  ${claudeAddCommand()}`
);
process.exit(failures ? 1 : 0);
