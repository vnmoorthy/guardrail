/**
 * npx tsx scripts/savings-chart.ts — draws docs/savings.png (1600x900) from
 * docs/savings.json: cost per 1,000 checks on Fireworks, Claude Opus 5.5 and
 * Claude Fable 5.2,
 * bars at true scale. Renders with headless Chrome (set CHROME to its path).
 */
import { promises as fs } from "fs";
import path from "path";
import { execFileSync } from "child_process";
import os from "os";
import { formatUsd } from "../src/lib/pricing";

async function main() {
  const root = process.cwd();
  const s = JSON.parse(await fs.readFile(path.join(root, "docs", "savings.json"), "utf8"));
  const fw: number = s.overall.fireworks.per_1k;
  const opus: number = s.overall.opus.per_1k;
  const fable: number = s.overall.fable.per_1k;
  const max = Math.max(fw, opus, fable);
  const W = 900; // bar track width in px
  const bar = (label: string, sub: string, usd: number, color: string) => `
    <div class="row">
      <div class="lab"><div class="name">${label}</div><div class="sub">${sub}</div></div>
      <div class="track"><div class="bar" style="width:${Math.max(2, (usd / max) * W)}px;background:${color}"></div>
      <span class="val">${formatUsd(usd)}</span></div>
    </div>`;
  const html = `<!doctype html><html><head><style>
    *{box-sizing:border-box;margin:0}
    body{width:1600px;height:900px;background:#f6f3ec;color:#10201b;font-family:ui-sans-serif,-apple-system,"Helvetica Neue",Arial,sans-serif;padding:88px 96px;position:relative}
    .eyebrow{color:#0a7a5a;font-size:22px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}
    h1{font-size:60px;font-weight:800;letter-spacing:-.02em;margin-top:14px}
    .lead{font-size:26px;color:#57615c;margin-top:14px}
    .chart{margin-top:64px;display:flex;flex-direction:column;gap:36px}
    .row{display:flex;align-items:center;gap:24px}
    .lab{width:260px;flex:none}.name{font-size:28px;font-weight:700}.sub{font-size:19px;color:#57615c;margin-top:4px}
    .track{display:flex;align-items:center;gap:20px;border-left:2px solid #cfc7b6;height:80px}
    .bar{height:80px;border-radius:0 8px 8px 0}
    .val{font-family:ui-monospace,Menlo,monospace;font-size:40px;font-weight:700}
    .src{position:absolute;left:96px;right:96px;bottom:56px;font-size:17px;color:#57615c;border-top:1px solid #e2dccf;padding-top:16px;line-height:1.5}
  </style></head><body>
    <div class="eyebrow">Guardrail · model cost</div>
    <h1>Cost per 1,000 checks</h1>
    <p class="lead">Same token counts, list prices. Guardrail runs its checks on Fireworks, not on either Claude model. Mean of ${s.runs_ok} live checks over three saved examples. Bars to scale.</p>
    <div class="chart">
      ${bar("Fireworks", "GLM 5.3 Flash Ultra-fast", fw, "#0a7a5a")}
      ${bar("Claude Opus 5.5", "same tokens, not run", opus, "#8a938e")}
      ${bar("Claude Fable 5.2", "same tokens, not run", fable, "#3d4641")}
    </div>
    <p class="src">Source: docs/savings.json (npm run savings, ${String(s.generated_at).slice(0, 10)}). List prices read ${s.prices_read_on}: Fireworks via nexus model list and fireworks.ai; Claude Fable 5.2 and Opus 5.5 via platform.claude.com pricing. Not an invoice; Claude's tokenizer would likely count more tokens; quality not compared; model cost only.</p>
  </body></html>`;
  const tmp = path.join(os.tmpdir(), `guardrail-savings-${process.pid}.html`);
  await fs.writeFile(tmp, html);
  const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  execFileSync(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--window-size=1600,900",
    `--screenshot=${path.join(root, "docs", "savings.png")}`,
    `file://${tmp}`,
  ], { stdio: "ignore", timeout: 60_000 });
  await fs.rm(tmp, { force: true });
  console.log("Wrote docs/savings.png");
}
void main();
