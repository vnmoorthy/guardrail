Build the **live demo page** for Guardrail: a judge or shopper opens one link and tries it in ten seconds, with no install and no key. Time box: 20 minutes. Work through Fireworks Nexus (the bar must say Nexus Auto; if it doesn't, stop and say so). Don't ask questions. Never print or commit a key.

Setup: `git checkout main && git pull`, then `git checkout -b jason/live-demo`. Run `npm ci` if packages changed.
You may only add or edit: `playground/`, `docs/index.html`, `docs/playground.js`, `docs/playground.css`, `docs/.nojekyll`, and one `"playground"` script in `package.json`. Don't touch `src/`, `mcp/`, `extension/`, `README.md` or other files.

What to build
1. A static page from `playground/main.ts`, bundled into `docs/playground.js` with `npx esbuild` (it already comes with tsx, so add no dependency). It must import the real decision code from `src/lib/rules-engine.ts` and the real saved checks in `src/components/rules/saved-extractions.json` (see `src/components/rules/preview.ts` for how the app does it). Never re-implement or fake a verdict.
2. Top: the Guardrail name, the headline "Your money rules, enforced on every AI agent.", one line saying what it does, and the button "Get it on GitHub" (https://github.com/vnmoorthy/guardrail).
3. Left (first on a phone): "1. Pick a page an AI agent wants to pay on": ADT monitoring plans, Coursera Plus, The Pragmatic Programmer ebook. Start on Coursera Plus.
4. Then "2. Set your rules": buttons Strict, Balanced, Relaxed with the same values as the app, plus a spending-limit slider ($5 to $500), subscriptions (Allow / Ask me / Block), longest commitment (1, 12, 36 months) and "Block early-cancellation fees".
5. Right: "3. Guardrail's answer": a receipt with the ALLOW, ASK ME or BLOCK stamp, the reasons with the page's own words quoted, due today, recurring, first-year cost. It changes at once when a rule or page changes.
6. Under the receipt, always visible: "These three pages were checked for real on Dec 20, 2026. This demo re-runs your rules in the browser, with no AI call. To check any page, install Guardrail." with a link to INSTALL.md on GitHub.
7. Look and feel: use the app's colours, fonts and stamp style from `src/app/globals.css`. Light and dark mode. No horizontal scrolling at 375px. Every control works with the keyboard and has a label. No trackers, no external scripts or fonts, no network requests.

Check it: serve `docs/` with `npx --yes serve docs -l 4173` or `python3 -m http.server 4173 -d docs`, open it, and confirm: Coursera is Ask me on Balanced and Block on Strict; ADT is Block; the ebook is Allow on Balanced; no console errors; it works at 375px. Run `npm run typecheck` and `npm test`.
Finish: commit, push `jason/live-demo`, open a pull request titled "Live demo page", and say in it exactly what you tested. Don't merge it and don't turn on GitHub Pages: Moorthy's side reviews and publishes it.
