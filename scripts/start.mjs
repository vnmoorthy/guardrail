#!/usr/bin/env node
// npm start — serve the production build on 127.0.0.1 (PORT, default 3000), with a plain
// message when there is no build, no key or the port is taken.
import { spawn } from "node:child_process";
import { ROOT, bad, bold, dim, findKey, guardrailAt, hasBuild, hasDeps, nextBin, ok, portFree, wantedPort, warn } from "./lib.mjs";

const port = wantedPort();

if (!hasDeps()) {
  bad("Dependencies aren't installed.");
  console.log("  Fix: npm run setup");
  process.exit(1);
}
if (!hasBuild()) {
  bad("There's no production build yet.");
  console.log("  Fix: npm run build   (or npm run setup, which also builds)");
  console.log(dim("  For development with live reload use npm run dev instead."));
  process.exit(1);
}
if (!(await portFree(port))) {
  const running = await guardrailAt(port);
  if (running) {
    ok(`Guardrail is already running at http://localhost:${port}`);
    process.exit(0);
  }
  bad(`Port ${port} is in use by another program.`);
  console.log(`  Fix: stop that program, or use another port: ${bold(`PORT=${port + 1} npm start`)}`);
  console.log(dim(`  (Windows PowerShell: $env:PORT=${port + 1}; npm start.) The extension's server address is set in its options page.`));
  process.exit(1);
}
if (!findKey().key) {
  warn("No Fireworks API key: the app runs, but checks will explain that a key is needed.");
  console.log(dim("  Add one with npm run setup."));
}

console.log(`${bold("Guardrail")} on ${bold(`http://localhost:${port}`)}  ${dim("(Ctrl+C to stop)")}`);
const child = spawn(process.execPath, [nextBin(), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: ROOT,
  stdio: "inherit",
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(signal ? 0 : (code ?? 0)));
