# Guardrail Chrome extension (Manifest V3)

Check the fine print before you pay. On any checkout or pricing page, click the
Guardrail icon and press **Check this page**. Guardrail reads the page's visible
text and the options already chosen on it (checked boxes, radios, dropdowns),
sends them to your Guardrail server, and shows **ALLOW / ASK ME / BLOCK** with
the costs, each reason and the page's own words as evidence.

## Load it

1. Start the Guardrail server: `npm run dev` in `guardrail/` (default `http://localhost:3000`).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick this `extension/` folder.
3. The settings page opens. **Test connection** should say *Connected*. Change the address if your server runs elsewhere.
4. Pin Guardrail in the toolbar, open a pricing/checkout page, click the icon, press **Check this page** (or Enter).

## What's in the popup

- Server status (Connected / API key missing / Server offline) with fix-it steps.
- Optional "What are you buying?" field, sent as `intent`.
- Live progress and timer while checking; then the verdict card: costs (due today, then, first-year estimate), reasons sorted Block → Ask → Note with the quoted evidence, and a flag when a quote couldn't be found on the page.
- **Copy summary**, **Trial reminder (.ics)** (when there's a free trial; reminds you 2 days before it converts), **Approve anyway** (two-step; logs an override in Activity, source `extension`), **Re-check**, **Check another**.
- The last verdict for a tab is kept for 30 minutes (the popup closes when you click the page).
- Clear messages for pages Chrome won't let extensions read (`chrome://`, Web Store, PDF viewer, `file://`).

## On-page reminder

On URLs that look like checkout / pricing / plans / subscribe pages **and** whose
text has a price and purchase words, a small "Guardrail: check before you pay"
button shows in the bottom-right corner. Clicking it opens the popup and runs
the check (Chrome 127+; otherwise it asks you to click the toolbar icon). Hide it
for a page with ×, or turn it off in Settings. It reads nothing until clicked.

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab` + `scripting` | Read the current tab's text, only after you click the icon. |
| `storage` | Server address, the on-page reminder switch, last verdict per tab (session only). |
| host `http://localhost/*`, `http://127.0.0.1/*` | Talk to the local Guardrail server (any port). |
| optional `http(s)://*/*` | Requested for one host only if you point the extension at a non-local server. |
| content script on checkout-like URLs | Show the on-page reminder; reads the page only when clicked. |

No `tabs`, `downloads` or `<all_urls>` permission. Requests carry
`Origin: chrome-extension://…`, which the API's cross-site guard accepts.

## API calls

- `GET /api/health` — status pill and settings test.
- `POST /api/check` — `{ url, pageText, intent?, source: "extension" }` (page text up to 150,000 characters).
- `POST /api/log/approve` — `{ id, source: "extension" }`.

## Files

`manifest.json`, `popup.html/.css/.js`, `options.html/.css/.js`, `styles.css`
(shared tokens, same as the web app), `shared.js` (settings, API client,
formatting, `.ics` ported from `src/lib/ics.ts`), `grab.js` (page reader),
`content.js` (on-page reminder), `background.js` (opens the popup from the
reminder), `icons/` (16/32/48/128).

`tools/make-icons.mjs` regenerates the icons (no dependencies).
`tools/e2e.mjs` is a headless-Chromium end-to-end test (needs `playwright-core`
and a throwaway server: `npx next dev -p 3200`, then
`node extension/tools/e2e.mjs`). It makes real checks.

Guardrail gives guidance, not financial or legal advice, and can misread pages.
