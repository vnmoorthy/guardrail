// End-to-end test of the Guardrail extension in headless Chromium.
//
//   node extension/tools/e2e.mjs [apiBase] [examplePage]
//
// Needs a Guardrail server (default http://localhost:3200, e.g. `npx next dev -p 3200`)
// and playwright-core (set PLAYWRIGHT_CORE to its path if it isn't installed here).
// The test loads a COPY of the extension with "tabs" and http://shop.test/* added,
// standing in for the activeTab grant a real toolbar click gives. It writes
// screenshots to a temp folder and makes real checks (and one approve) against
// the server's activity log, so point it at a throwaway server.
import { createRequire } from "node:module";
import os from "node:os";
import { fileURLToPath } from "node:url";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = process.argv[2] || "http://localhost:3200";
const EXAMPLE = process.argv[3] || path.join(HERE, "..", "..", "examples", "02-free-trial-coursera-plus.txt");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "guardrail-ext-e2e-"));
const EXT = path.join(OUT, "ext");
fs.cpSync(path.join(HERE, ".."), EXT, { recursive: true });
{
  const mf = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
  mf.permissions.push("tabs");
  mf.host_permissions.push("http://shop.test/*");
  fs.writeFileSync(path.join(EXT, "manifest.json"), JSON.stringify(mf, null, 2));
}
console.log("screenshots:", OUT);
const text = fs.readFileSync(EXAMPLE, "utf8").split("\n").filter(l => !l.startsWith("#")).join("\n");

const html = `<!doctype html><html><head><title>Coursera Plus — checkout</title></head><body>
<header><nav>Home · Browse</nav></header><main><h1>Coursera Plus</h1>
${text.split("\n").filter(Boolean).map(p => `<p>${p.replace(/</g,"&lt;")}</p>`).join("\n")}
<label><input type="checkbox" checked> Add Career Certificate prep pack (+$9.99/month)</label>
<label><select name="cycle"><option>Billed Annually</option><option selected>Billed Monthly</option></select></label>
<button>Start free trial</button></main></body></html>`;
const server = http.createServer((req, res) => { res.writeHead(200, {"content-type": "text/html"}); res.end(html); }).listen(8799);

const ctx = await chromium.launchPersistentContext(path.join(OUT, "profile-" + Date.now()), {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP shop.test 127.0.0.1:8799"],
  viewport: { width: 1100, height: 800 },
});
const results = [];
const ok = (name, cond, extra = "") => { results.push(`${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };
try {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const id = new URL(sw.url()).host;
  ok("service worker loaded", !!id, id);
  await new Promise(r => setTimeout(r, 1000));

  // Options page (opened automatically on install)
  let opts;
  for (let i = 0; i < 20 && !opts; i++) {
    opts = ctx.pages().find(p => p.url().includes("options.html"));
    if (!opts) await new Promise(r => setTimeout(r, 500));
  }
  ok("options page auto-opened on install", !!opts);
  if (!opts) { opts = await ctx.newPage(); await opts.goto(`chrome-extension://${id}/options.html`); }
  const errors = [];
  opts.on("pageerror", e => errors.push("options: " + e.message));
  await opts.fill("#api-base", API.replace(/^http:\/\//, "") + "/");
  await opts.click("#save");
  await opts.waitForSelector("#test-result .notice", { timeout: 15000 });
  await opts.waitForTimeout(500);
  const testText = await opts.textContent("#test-result");
  ok("options save + test connection", /Connected/.test(testText), JSON.stringify(testText));
  ok("options normalised address", (await opts.inputValue("#api-base")) === API);
  await opts.screenshot({ path: path.join(OUT, "options-light.png"), fullPage: true });
  await opts.emulateMedia({ colorScheme: "dark" }); await opts.waitForTimeout(400);
  await opts.screenshot({ path: path.join(OUT, "options-dark.png"), fullPage: true });

  // Bad address
  await opts.fill("#api-base", "http://localhost:3999");
  await opts.click("#test");
  await opts.waitForFunction(() => /Couldn't connect/.test(document.querySelector("#test-result").textContent), null, { timeout: 10000 });
  ok("options test bad address -> Couldn't connect", true);

  // Checkout page with pill
  const shop = await ctx.newPage();
  shop.on("pageerror", e => errors.push("shop: " + e.message));
  await shop.goto("http://shop.test/checkout/coursera-plus");
  const pill = await shop.waitForSelector("guardrail-pill", { timeout: 8000 }).catch(() => null);
  ok("pill shown on checkout page", !!pill);
  await shop.screenshot({ path: path.join(OUT, "pill.png"), clip: { x: 700, y: 700, width: 400, height: 100 } });
  // pill on a non-purchase page with matching URL but no prices
  const blank = await ctx.newPage();
  await blank.route("http://shop.test/order-history", r => r.fulfill({ contentType: "text/html", body: "<html><body><p>" + "Your past orders will show here. ".repeat(10) + "</p></body></html>" }));
  await blank.goto("http://shop.test/order-history");
  await blank.waitForTimeout(3000);
  ok("no pill on page without prices", (await blank.$("guardrail-pill")) === null);
  await blank.close();

  // Popup as a tab, pointed at the shop tab
  const popup = await ctx.newPage();
  popup.on("pageerror", e => errors.push("popup: " + e.message));
  popup.on("console", m => { if (m.type() === "error") errors.push("popup console: " + m.text()); });
  await popup.setViewportSize({ width: 384, height: 700 });
  await popup.addInitScript(() => {
    const orig = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (q) => (q && q.active ? orig({ url: "*://shop.test/*" }) : orig(q));
    navigator.clipboard.writeText = async (t) => { window.__copied = t; };
  });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForSelector("#status.ok", { timeout: 10000 });
  ok("popup status connected", true, await popup.textContent("#status"));
  ok("popup shows site", (await popup.textContent("#site-name")) === "shop.test");
  await popup.screenshot({ path: path.join(OUT, "popup-idle.png"), fullPage: true });
  await popup.fill("#intent", "start the Coursera Plus monthly free trial");
  await popup.press("#intent", "Enter");
  await popup.waitForSelector(".loading", { timeout: 3000 });
  await popup.screenshot({ path: path.join(OUT, "popup-loading.png"), fullPage: true });
  await popup.waitForSelector(".verdict", { timeout: 60000 });
  const word = await popup.textContent(".verdict-word");
  ok("verdict rendered", /ASK ME|BLOCK|ALLOW/.test(word), word);
  const reasons = await popup.$$eval(".reason", els => els.map(e => e.innerText.replace(/\s+/g, " ")));
  results.push("  reasons: " + JSON.stringify(reasons));
  results.push("  meta: " + await popup.textContent(".meta"));
  results.push("  costs: " + (await popup.textContent(".costs").catch(() => "none")));
  await popup.screenshot({ path: path.join(OUT, "popup-verdict-light.png"), fullPage: true });
  await popup.emulateMedia({ colorScheme: "dark" }); await popup.waitForTimeout(400);
  await popup.screenshot({ path: path.join(OUT, "popup-verdict-dark.png"), fullPage: true });
  await popup.emulateMedia({ colorScheme: "light" });

  // Copy
  await popup.click("text=Copy summary");
  await popup.waitForSelector(".toast");
  const clip = await popup.evaluate(() => window.__copied || "");
  ok("copy summary", clip.startsWith("Guardrail:"), JSON.stringify(clip.slice(0, 160)));

  // ICS
  const ics = await popup.$("text=Trial reminder (.ics)");
  if (ics) {
    const [dl] = await Promise.all([popup.waitForEvent("download"), ics.click()]);
    const p = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(p);
    const body = fs.readFileSync(p, "utf8");
    ok("ics download", body.startsWith("BEGIN:VCALENDAR") && body.includes("DTSTART;VALUE=DATE:"), dl.suggestedFilename());
  } else ok("ics button present (trial_days>0)", false);

  // Approve anyway (two-step)
  const approve = await popup.$("text=Approve anyway");
  if (approve) {
    await approve.click();
    const confirmText = await approve.textContent();
    await approve.click();
    await popup.waitForSelector("text=Approved — logged in Activity", { timeout: 10000 });
    ok("approve two-step", /Confirm/.test(confirmText));
    const log = await (await fetch(`${API}/api/log`)).json();
    const entries = log.entries || log;
    const ov = entries.find(e => e.kind === "override");
    const ck = entries.find(e => e.kind === "check");
    ok("override logged with source extension", ov && ov.source === "extension");
    ok("check logged with source extension", ck && ck.source === "extension");
  }
  await popup.screenshot({ path: path.join(OUT, "popup-after-actions.png"), fullPage: true });

  // Reopen popup: restored verdict
  await popup.reload();
  await popup.waitForSelector(".verdict", { timeout: 5000 });
  ok("verdict restored on reopen", /checked/.test(await popup.textContent(".meta")));

  // Check another -> resets
  await popup.click("text=Check another");
  ok("check another resets", (await popup.$(".verdict")) === null);

  // Restricted page
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => { chrome.tabs.query = async () => [{ id: 999999, url: "chrome://settings/", title: "Settings" }]; });
  await p2.goto(`chrome-extension://${id}/popup.html`);
  await p2.waitForSelector(".notice");
  ok("restricted page message", /can't read this page/.test(await p2.textContent("#out")) && await p2.isDisabled("#check"));
  await p2.setViewportSize({ width: 384, height: 420 });
  await p2.screenshot({ path: path.join(OUT, "popup-restricted.png") });

  // Offline server
  await opts.bringToFront();
  await opts.fill("#api-base", "http://localhost:3999");
  await opts.click("#save");
  await opts.waitForTimeout(800);
  const p3 = await ctx.newPage();
  await p3.setViewportSize({ width: 384, height: 420 });
  await p3.addInitScript(() => { const o = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (q) => (q && q.active ? o({ url: "*://shop.test/*" }) : o(q)); });
  await p3.goto(`chrome-extension://${id}/popup.html`);
  await p3.waitForSelector("#status.bad", { timeout: 10000 });
  ok("offline banner", /isn't running/.test(await p3.textContent("#banner")));
  await p3.screenshot({ path: path.join(OUT, "popup-offline.png") });
  await opts.click("#reset");

  ok("no page errors", errors.length === 0, JSON.stringify(errors));
} catch (e) {
  results.push("ERROR " + e.stack);
} finally {
  console.log(results.join("\n"));
  process.exitCode = results.some(r => r.startsWith("FAIL") || r.startsWith("ERROR")) ? 1 : 0;
  await ctx.close();
  server.close();
}
