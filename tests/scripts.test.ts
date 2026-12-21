import { spawnSync } from "child_process";
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "fs";
import net from "net";
import os from "os";
import path from "path";
import zlib from "zlib";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  ROOT, crc32, makeZip, nodeOk, portFree, readEnvValue, setEnvValue, shellQuote, verifyKey, writeKey,
} from "../scripts/lib.mjs";

const tmp = mkdtempSync(path.join(os.tmpdir(), "guardrail scripts "));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("node version", () => {
  it("needs Node 22+", () => {
    expect(nodeOk("22.0.0")).toBe(true);
    expect(nodeOk("v24.1.0")).toBe(true);
    expect(nodeOk("20.18.0")).toBe(false);
  });
});

describe(".env.local editing", () => {
  it("reads plain, quoted, exported and commented values", () => {
    expect(readEnvValue("FIREWORKS_API_KEY=abc", "FIREWORKS_API_KEY")).toBe("abc");
    expect(readEnvValue('export FIREWORKS_API_KEY="a b"', "FIREWORKS_API_KEY")).toBe("a b");
    expect(readEnvValue("FIREWORKS_API_KEY=abc # note", "FIREWORKS_API_KEY")).toBe("abc");
    expect(readEnvValue("# FIREWORKS_API_KEY=abc\nFIREWORKS_API_KEY=", "FIREWORKS_API_KEY")).toBe("");
  });

  it("replaces the key line and keeps every other line", () => {
    const before = "# comment\nFIREWORKS_API_KEY=\n# FIREWORKS_MODEL=x\nGUARDRAIL_ALLOWED_HOSTS=a\n";
    const after = setEnvValue(before, "FIREWORKS_API_KEY", "new");
    expect(after).toBe("# comment\nFIREWORKS_API_KEY=new\n# FIREWORKS_MODEL=x\nGUARDRAIL_ALLOWED_HOSTS=a\n");
    expect(setEnvValue("A=1\n", "FIREWORKS_API_KEY", "k")).toBe("A=1\nFIREWORKS_API_KEY=k\n");
    expect(setEnvValue("FIREWORKS_API_KEY=a\nFIREWORKS_API_KEY=b\n", "FIREWORKS_API_KEY", "c")).toBe("FIREWORKS_API_KEY=c\n");
  });

  it("writes the key owner-only (0600), even over an existing file", async () => {
    const file = path.join(tmp, ".env.local");
    writeFileSync(file, "OTHER=1\n", { mode: 0o644 });
    await writeKey("test-key", file);
    expect(readEnvValue(readFileSync(file, "utf8"), "FIREWORKS_API_KEY")).toBe("test-key");
    expect(readFileSync(file, "utf8")).toContain("OTHER=1");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe("key check", () => {
  const fake = (status: number) => async () => new Response("{}", { status });
  it("maps Fireworks answers without a model call", async () => {
    vi.stubEnv("GUARDRAIL_SKIP_KEY_CHECK", "");
    expect(await verifyKey("k", { fetchImpl: fake(200) })).toBe("accepted");
    expect(await verifyKey("k", { fetchImpl: fake(401) })).toBe("rejected");
    expect(await verifyKey("k", { fetchImpl: fake(403) })).toBe("rejected");
    expect(await verifyKey("k", { fetchImpl: fake(503) })).toBe("unreachable");
    expect(await verifyKey("k", { fetchImpl: () => Promise.reject(new Error("offline")) })).toBe("unreachable");
    vi.unstubAllEnvs();
  });
});

describe("port check", () => {
  it("sees a taken port", async () => {
    const srv = net.createServer();
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as net.AddressInfo).port;
    expect(await portFree(port)).toBe(false);
    await new Promise<void>((r) => srv.close(() => r()));
    expect(await portFree(port)).toBe(true);
  });
});

describe("shell quoting", () => {
  it("quotes paths with spaces for POSIX shells and cmd.exe", () => {
    expect(shellQuote("/a/b")).toBe("/a/b");
    expect(shellQuote("/x/Fireworks Online/tsx", false)).toBe("'/x/Fireworks Online/tsx'");
    expect(shellQuote("/x/it's", false)).toBe("'/x/it'\\''s'");
    expect(shellQuote("C:\\Program Files\\node.exe", true)).toBe('"C:\\Program Files\\node.exe"');
  });
});

/** Minimal zip reader: local headers only. */
function unzip(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const crc = buf.readUInt32LE(i + 14);
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString();
    const body = buf.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    expect(crc32(data)).toBe(crc);
    out[name] = data.toString();
    i += 30 + nameLen + extra + size;
  }
  return out;
}

describe("zip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips stored and deflated entries", () => {
    const zip = makeZip([
      { name: "a.txt", data: Buffer.from("x") },
      { name: "dir/b.js", data: Buffer.from("hello ".repeat(200)) },
    ]);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(unzip(zip)).toEqual({ "a.txt": "x", "dir/b.js": "hello ".repeat(200) });
  });

  it("packages the extension without tools/ and store/", () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "package-extension.mjs")], { encoding: "utf8" });
    expect(r.status).toBe(0);
    const version = JSON.parse(readFileSync(path.join(ROOT, "extension", "manifest.json"), "utf8")).version;
    const files = Object.keys(unzip(readFileSync(path.join(ROOT, "dist", `guardrail-extension-${version}.zip`))));
    expect(files).toContain("manifest.json");
    expect(files.some((f) => f.startsWith("tools/") || f.startsWith("store/"))).toBe(false);
  });
});

describe("npm run setup (non-interactive)", () => {
  it("writes the key from the environment to .env.local with mode 0600 and never prints it", () => {
    const dir = path.join(tmp, "repo with spaces");
    mkdirSync(path.join(dir, "scripts"), { recursive: true });
    for (const f of ["lib.mjs", "setup.mjs"]) cpSync(path.join(ROOT, "scripts", f), path.join(dir, "scripts", f));
    cpSync(path.join(ROOT, ".env.example"), path.join(dir, ".env.example"));
    const secret = "fw_test_" + "x".repeat(24);
    const r = spawnSync(process.execPath, [path.join(dir, "scripts", "setup.mjs"), "--skip-install", "--skip-build"], {
      encoding: "utf8",
      env: { ...process.env, FIREWORKS_API_KEY: secret, GUARDRAIL_SKIP_KEY_CHECK: "1", CI: "1" },
      input: "",
    });
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain(secret);
    expect(r.stdout).toContain("npm start");
    const env = readFileSync(path.join(dir, ".env.local"), "utf8");
    expect(readEnvValue(env, "FIREWORKS_API_KEY")).toBe(secret);
    if (process.platform !== "win32") expect(statSync(path.join(dir, ".env.local")).mode & 0o777).toBe(0o600);

    // A second run with a different key in the environment must not overwrite it,
    // and tightens a key file that others can read.
    if (process.platform !== "win32") chmodSync(path.join(dir, ".env.local"), 0o644);
    const r2 = spawnSync(process.execPath, [path.join(dir, "scripts", "setup.mjs"), "--skip-install", "--skip-build"], {
      encoding: "utf8",
      env: { ...process.env, FIREWORKS_API_KEY: "other-key", GUARDRAIL_SKIP_KEY_CHECK: "1", CI: "1" },
      input: "",
    });
    expect(r2.status).toBe(0);
    expect(readEnvValue(readFileSync(path.join(dir, ".env.local"), "utf8"), "FIREWORKS_API_KEY")).toBe(secret);
    if (process.platform !== "win32") expect(statSync(path.join(dir, ".env.local")).mode & 0o777).toBe(0o600);
    expect(r2.stdout + r2.stderr).not.toContain(secret);
  });
});
