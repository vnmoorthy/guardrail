# Store lane — progress (privacy policy, listing draft, promo images)

Scope: only `docs/PRIVACY.md`, `docs/STORE_LISTING.md`, `extension/store/*` and this file. No source
files were edited, no server was started, `.env.local` was never read or printed, nothing pushed.

## Done

### `docs/PRIVACY.md` — plain-English privacy policy, cited to the code
Every claim carries a file path and, where useful, line numbers. Sources read: `src/lib/store.ts`,
`check.ts`, `llm.ts`, `extract.ts`, `netguard.ts`, `env.ts`, `api.ts`, `types.ts`, `rules-engine.ts`,
all four API routes, `mcp/server.ts`, `src/app/layout.tsx`, `src/components/ThemeToggle.tsx`,
`ActivityLog.tsx`, `extension/{manifest.json,shared.js,popup.js,grab.js,content.js,background.js,options.js}`,
`.gitignore`, `package.json`. Covers:
- Extension → local server payload (`pageText` ≤150,000 chars + selected-option labels, URL with
  query/fragment stripped ≤2,048, optional `intent`, `source: "extension"`); input values are not read.
- Web app and MCP paths (same `runCheck()`), theme-only `localStorage`.
- URL checks: server-side fetch, SSRF guard, what the merchant sees.
- Fireworks: the one external recipient — trimmed page text ≤24,000 chars, intent, API key; never
  rules or log; up to 2 requests per check; Fireworks' own policy governs its handling (no promise
  made on Fireworks' behalf).
- Local storage: `data/activity_log.json` (fields, max 500 entries, no auto-expiry, no page text or
  quotes, `top_reason` can include short page names/descriptions), `data/rules.json`, transient
  lock/tmp files, `.env.local`.
- Extension storage: `chrome.storage.sync` (2 settings), `chrome.storage.session` (last verdict per
  tab ≤30 min, pending check), `.ics` download / clipboard only on click, content-script local read
  (≤60,000 chars on checkout-like URLs, nothing transmitted).
- No selling, no ads, no analytics, no accounts; no encryption-at-rest claim; retention table; how
  to delete each store; localhost Host allowlist and cross-site guard.

### `docs/STORE_LISTING.md` — Chrome Web Store draft
- Name: "Guardrail — check the fine print before you pay" (47/75 chars, verified with node).
- Summary: 129/132 chars, verified with node.
- Full description, single-purpose statement, category (Shopping), language, keywords.
- Permission justifications for `activeTab`, `scripting`, `storage`, localhost host permissions,
  optional `http(s)://*/*`, and the content-script URL patterns (incl. the "all sites" install
  warning). Remote code: No.
- Data-use disclosures aligned with `PRIVACY.md` (Website content: yes; Web history: yes;
  PII: incidental; Financial/payment, Auth, Comms, Health, Location, User activity: no) plus the
  three Limited Use certifications.
- Assets table; notes that the privacy policy URL must be hosted publicly and that screenshots are
  still needed (not in this lane).

### `extension/store/` — promo images
- `promo-tile-440x280.png` — 440×280 PNG (verified with `file`).
- `marquee-1400x560.png` — 1400×560 PNG (verified with `file`).
- Sources kept for re-rendering: `promo-tile.html`, `marquee.html`, `render.py` (Python Playwright,
  run from the scratchpad). Colours are the light-theme tokens from `src/app/globals.css`
  (`#f7f7f5`, `#17171a`, `#0b7a5f`, `#075f4a`, allow/ask/block soft + line colours). Copy is
  truthful: product name, tagline "Check the fine print before you pay.", the three verdict pills,
  and a graphic explaining what each verdict means (not a fake screenshot; no invented stats or
  merchant data). Both PNGs were viewed after rendering.

## Notes for the main loop (not in this lane's scope)
- `extension/manifest.json` `description` is 140 characters; if the dashboard pre-fills the store
  summary from it, it exceeds the 132-char limit — use the 129-char summary from `STORE_LISTING.md`.
- The real `data/activity_log.json` contains an older entry whose `url` still has a query string
  (`shop.example.com/checkout?session=…`, source `extension`). Current code strips it; the privacy
  policy says existing entries are not rewritten. Clearing the log before the demo would remove it.
- Chrome Web Store submission still needs: a public URL hosting `docs/PRIVACY.md`, at least one
  screenshot (1280×800 or 640×400), and a hosted build of the server the reviewer can't run —
  the listing is explicit that the extension requires the self-hosted server.
