// Shared helpers for scripts/{setup,start,doctor,package-extension}.mjs.
// Plain Node (no dependencies), so they run before `npm install`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, promises as fs, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENV_FILE = path.join(ROOT, ".env.local");
export const MIN_NODE_MAJOR = 22;
export const DEFAULT_PORT = 3000;
export const KEY_URL = "https://app.fireworks.ai/settings/users/api-keys";
const MODELS_URL = "https://api.fireworks.ai/inference/v1/models";
const isWin = process.platform === "win32";

// ── output ──────────────────────────────────────────────────────────────
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (color ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const bold = paint(1);
export const dim = paint(2);
export const green = paint(32);
export const red = paint(31);
export const yellow = paint(33);
export const ok = (msg) => console.log(`${green("✓")} ${msg}`);
export const warn = (msg) => console.log(`${yellow("!")} ${msg}`);
export const bad = (msg) => console.log(`${red("✗")} ${msg}`);

// ── node ────────────────────────────────────────────────────────────────
export function nodeMajor(version = process.versions.node) {
  return Number(String(version).replace(/^v/, "").split(".")[0]);
}
export function nodeOk(version = process.versions.node) {
  return nodeMajor(version) >= MIN_NODE_MAJOR;
}

// ── .env.local ──────────────────────────────────────────────────────────
/** Value of KEY in dotenv text ("" when absent or empty). Handles quotes and `export`. */
export function readEnvValue(text, key) {
  let found = "";
  for (const raw of String(text).split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || m[1] !== key) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    } else {
      v = v.replace(/\s+#.*$/, "");
    }
    found = v.trim();
  }
  return found;
}

/** dotenv text with KEY set to value: replaces the existing (active or blank) line or appends one. */
export function setEnvValue(text, key, value) {
  const lines = String(text).split(/\r?\n/);
  const re = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);
  let done = false;
  const out = lines.map((l) => {
    if (!done && re.test(l)) {
      done = true;
      return `${key}=${value}`;
    }
    return re.test(l) ? null : l;
  }).filter((l) => l !== null);
  if (!done) {
    if (out.length && out[out.length - 1] === "") out.pop();
    out.push(`${key}=${value}`, "");
  }
  return out.join("\n");
}

/** The key from the environment or .env.local, and where it came from. Never logged. */
export function findKey() {
  if (process.env.FIREWORKS_API_KEY?.trim()) {
    return { key: process.env.FIREWORKS_API_KEY.trim(), source: "environment" };
  }
  try {
    const key = readEnvValue(readFileSync(ENV_FILE, "utf8"), "FIREWORKS_API_KEY");
    if (key) return { key, source: ".env.local" };
  } catch {
    /* no file */
  }
  return { key: "", source: "" };
}

/** Write .env.local with the key, owner-only (0600). Keeps every other line. */
export async function writeKey(key, file = ENV_FILE) {
  let text;
  try {
    text = await fs.readFile(file, "utf8");
  } catch {
    try {
      text = await fs.readFile(path.join(path.dirname(file), ".env.example"), "utf8");
    } catch {
      text = "";
    }
  }
  await fs.writeFile(file, setEnvValue(text, "FIREWORKS_API_KEY", key), { mode: 0o600 });
  await fs.chmod(file, 0o600).catch(() => undefined); // mode only applies on create
}

/**
 * Ask Fireworks whether the key works, without a model call (lists models).
 * → "accepted" | "rejected" | "unreachable" | "skipped" (GUARDRAIL_SKIP_KEY_CHECK=1, for tests)
 */
export async function verifyKey(key, { timeoutMs = 10_000, fetchImpl = fetch } = {}) {
  if (process.env.GUARDRAIL_SKIP_KEY_CHECK === "1") return "skipped";
  try {
    const res = await fetchImpl(MODELS_URL, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401 || res.status === 403) return "rejected";
    if (res.ok) return "accepted";
    return "unreachable";
  } catch {
    return "unreachable";
  }
}

// ── build / deps / port ─────────────────────────────────────────────────
export const hasDeps = () =>
  ["next", "tsx", "@modelcontextprotocol/sdk"].every((p) =>
    existsSync(path.join(ROOT, "node_modules", ...p.split("/"), "package.json"))
  );
export const hasBuild = () => existsSync(path.join(ROOT, ".next", "BUILD_ID"));
export const nextBin = () => path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

export function wantedPort() {
  const p = Number(process.env.PORT || DEFAULT_PORT);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : DEFAULT_PORT;
}

/** true when nothing listens on host:port. */
export function portFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

/** The /api/health JSON if a Guardrail server answers on the port, else null. */
export async function guardrailAt(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2_000) });
    const body = await res.json();
    return body && body.ok === true && "keyConfigured" in body ? body : null;
  } catch {
    return null;
  }
}

// ── running npm / claude ────────────────────────────────────────────────
/** Run npm with args in ROOT, inheriting stdio. Uses the npm that launched us when there is one. */
export function runNpm(args) {
  const cli = process.env.npm_execpath;
  const [cmd, argv, shell] =
    cli && /\.c?js$/.test(cli) ? [process.execPath, [cli, ...args], false] : ["npm", args, isWin];
  return spawnSync(cmd, argv, { cwd: ROOT, stdio: "inherit", shell }).status ?? 1;
}

/** How an MCP client should launch the server: absolute paths, no shell. */
export function mcpLaunch() {
  const server = path.join(ROOT, "mcp", "server.ts");
  if (isWin) {
    return { command: process.execPath, args: [path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), server] };
  }
  return { command: path.join(ROOT, "node_modules", ".bin", "tsx"), args: [server] };
}

/** Quote one argument for display in a POSIX shell or cmd.exe. */
export function shellQuote(arg, win = isWin) {
  if (/^[A-Za-z0-9_\-./:=@\\]+$/.test(arg)) return arg;
  return win ? `"${arg.replace(/"/g, '""')}"` : `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function claudeAddArgs() {
  const { command, args } = mcpLaunch();
  return ["mcp", "add", "guardrail", "--", command, ...args];
}
export const claudeAddCommand = (win = isWin) =>
  ["claude", ...claudeAddArgs()].map((a) => shellQuote(a, win)).join(" ");

export function hasClaudeCli() {
  const r = spawnSync("claude", ["--version"], { stdio: "ignore", shell: isWin, timeout: 10_000 });
  return r.status === 0;
}

/** Start the MCP server and wait for its reply to `initialize`. → { ok, detail } */
export function mcpStarts(timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const { command, args } = mcpLaunch();
    if (!existsSync(command)) return resolve({ ok: false, detail: "tsx is not installed" });
    const child = spawn(command, args, { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"], shell: false });
    let out = "";
    let err = "";
    const done = (res) => {
      clearTimeout(timer);
      child.kill();
      resolve(res);
    };
    const timer = setTimeout(() => done({ ok: false, detail: "no answer within 20 s" }), timeoutMs);
    child.stdout.on("data", (d) => {
      out += d;
      if (out.includes('"serverInfo"')) done({ ok: true, detail: "" });
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => done({ ok: false, detail: e.message }));
    child.on("exit", (code) => done({ ok: false, detail: `exited with code ${code}. ${err.trim().split("\n").pop() ?? ""}` }));
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "guardrail-doctor", version: "1" } },
      }) + "\n"
    );
  });
}

// ── prompts ─────────────────────────────────────────────────────────────
export const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY) && !process.env.CI;

/** Read one line. With hidden: true nothing is echoed (for the API key). */
export function ask(question, { hidden = false } = {}) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let buf = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          return reject(new Error("cancelled"));
        }
        if (ch === "\r" || ch === "\n") {
          cleanup();
          process.stdout.write("\n");
          return resolve(buf.trim());
        }
        if (ch === "\u007f" || ch === "\b") {
          if (buf) {
            buf = buf.slice(0, -1);
            if (!hidden) process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        buf += ch;
        if (!hidden) process.stdout.write(ch);
      }
    };
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause();
    };
    stdin.on("data", onData);
  });
}

export async function confirm(question) {
  const a = (await ask(`${question} [y/N] `)).toLowerCase();
  return a === "y" || a === "yes";
}

// ── zip (store + deflate, no dependency) ────────────────────────────────
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a zip archive from [{ name, data }] (names use "/"). Fixed timestamp for reproducible output. */
export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, "utf8");
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    local.copy(central, 8, 6, 30); // flags … extra length
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}
