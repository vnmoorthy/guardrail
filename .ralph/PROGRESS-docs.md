# Docs lane progress (visual assets)

All assets were produced from the real running product: an isolated copy of the repo ran `next dev` on port 3300, and Playwright (Chromium) drove the UI at 1440×900, device scale 2 (mobile shot at 390×844, DSF 2). Every verdict below is a live Fireworks extraction + deterministic rules result, waited for in the DOM (`#verdict-title`). The dev overlay and sticky nav were hidden only for the cropped card shots; the full-page viewport shots are untouched. Servers were stopped and temp copies removed afterwards.

## Files

### `docs/`
- `docs/hero.png` — 2400×1200 hero banner (252 KB): "Guardrail", tagline "Your money rules, enforced on every AI agent.", ALLOW / ASK ME / BLOCK pills and real verdict cards (BLOCK in front, ASK ME and ALLOW peeking behind), dark brand palette from `src/app/globals.css`.
- `docs/hero.svg` — self-contained vector source for `hero.png` (real card crops embedded as data URIs); re-render with any SVG rasteriser at 2× for 2400×1200.
- `docs/architecture.svg` — architecture diagram (1560×880, white rounded card so it reads on GitHub light and dark): AI agent → MCP server, Chrome extension and web app → Check API → `runCheck()` core (SSRF-guarded fetch → readable text → Fireworks LLM JSON extraction with verbatim quotes → evidence check → deterministic rules engine reading `rules.json`) → ALLOW / ASK ME / BLOCK → activity log.
- `docs/architecture.png` — 2× raster export of `architecture.svg` (3120×1760, 492 KB).

### `docs/screenshots/` (all 2880×1800 unless noted, DSF 2)
- `home-hero-light.png` — home page hero, light theme, before any check.
- `home-block-verdict.png` — home with a real BLOCK verdict for the "ADT Pro Install monitoring plans" example chip (36-month commitment, early-termination fee, recurring $49.99/mo).
- `home-ask-verdict.png` — home with a real ASK ME verdict for the "Coursera Plus pricing" example chip ($59/mo subscription, 7-day trial converts to paid).
- `home-allow-verdict.png` — home with a real ALLOW verdict for the "The Pragmatic Programmer, 20th Anniversary Edition (ebook)" example chip ($39.99 one-time).
- `home-block-verdict-dark.png` — dark-theme home with a real BLOCK verdict (ADT example chip).
- `home-hero-dark.png` — dark-theme home hero before any check (bonus).
- `mobile-ask-verdict.png` — 780×1688 (390×844 @2×) mobile verdict card, real ASK ME result for the Coursera example chip.
- `rules-page.png` — Rules page showing the default money rules (spending limit, subscriptions, commitment, added fees, early-termination fees, free trials).
- `activity-page.png` — Activity log after the screenshot runs, showing real web checks with ALLOW / ASK ME / BLOCK verdicts and latencies.
- `connect-page.png` — Connect page: server/API key/model status and MCP setup commands (captured from a copy at `/private/tmp/guardrail` so the displayed path is clean; nothing else altered).
- `card-block.png` — cropped BLOCK verdict card (ADT example, 994×2298) used in the hero; from a separate real run whose extractions included an added-fees finding.
- `card-ask.png` — cropped ASK ME verdict card (Coursera example, 994×2198) used in the hero.
- `card-allow.png` — cropped ALLOW verdict card (PragProg example, 994×1130) used in the hero.
- `card-block-dark.png` — cropped dark-theme BLOCK verdict card (994×2298).

## Notes / caveats
- Live model extraction varies between runs: the viewport shots and the card crops come from different runs, so reason counts/latencies differ slightly between them (same verdicts).
- `card-block.png` shows a real "Extra fees add $599.00 (1198.2% …)" finding from the current rules engine — known review finding, left visible rather than re-rolled away.
- PNG sizes: every file is under 500 KB; `hero.png` is palette-quantised (quality 92) to reach 252 KB.
- Another lane's commit `1644269` swept the first versions of these docs files into git; this lane's commit replaces the hero/card files with the final versions and adds this progress file.
