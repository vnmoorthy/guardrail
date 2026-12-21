#!/usr/bin/env node
// npm run package:extension — zip extension/ (without tools/ and store/) to
// dist/guardrail-extension-<version>.zip, ready for the Chrome Web Store. No dependencies.
import { promises as fs } from "node:fs";
import path from "node:path";
import { ROOT, makeZip, ok } from "./lib.mjs";

const SRC = path.join(ROOT, "extension");
const EXCLUDE_DIRS = new Set(["tools", "store", "node_modules"]);
const EXCLUDE_FILES = /^(\.DS_Store|Thumbs\.db|\..*\.swp)$|\.map$/;

/** Files to ship, relative to extension/, sorted, "/"-separated. */
async function listFiles(dir = SRC, rel = "") {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (rel === "" && EXCLUDE_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith(".")) continue;
      out.push(...(await listFiles(path.join(dir, entry.name), relPath)));
    } else if (entry.isFile() && !EXCLUDE_FILES.test(entry.name)) {
      out.push(relPath);
    }
  }
  return out.sort();
}

async function main() {
  const manifest = JSON.parse(await fs.readFile(path.join(SRC, "manifest.json"), "utf8"));
  const files = await listFiles();
  const entries = await Promise.all(
    files.map(async (name) => ({ name, data: await fs.readFile(path.join(SRC, ...name.split("/"))) }))
  );
  const out = path.join(ROOT, "dist", `guardrail-extension-${manifest.version}.zip`);
  await fs.mkdir(path.dirname(out), { recursive: true });
  const zip = makeZip(entries);
  await fs.writeFile(out, zip);
  ok(`${path.relative(ROOT, out)} — ${files.length} files, ${(zip.length / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
