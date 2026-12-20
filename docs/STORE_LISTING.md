# Chrome Web Store listing — draft

Draft copy for the Chrome Web Store developer dashboard. Every claim matches what the extension and
its local server actually do; see [`PRIVACY.md`](./PRIVACY.md) for the file-by-file evidence.
The extension is a client for the self-hosted Guardrail server in this repository — it does nothing
on its own until that server is running with a Fireworks API key.

## Name (47 / 75 characters)

Guardrail — check the fine print before you pay

## Summary (129 / 132 characters)

Before you pay, Guardrail reads the page's real terms, quotes the evidence and answers Allow, Ask me or Block against your rules.

## Category

**Shopping** (primary). Fits **Productivity → Tools** if a second category is ever offered.

## Language

English

## Single purpose statement

Guardrail checks the checkout, pricing or subscription page you are viewing against your own money
rules: when you click **Check this page**, it reads that page's visible text and already-selected
options, sends them to your Guardrail server, and shows an **Allow**, **Ask me** or **Block** verdict
with the reasons and the page's own words as evidence.

## Full description

**Check the fine print before you pay.**

Free trials that turn into charges. "Annual plan, billed monthly." Early-termination fees.
Pre-ticked add-ons. Fees added at the last step. Guardrail reads the page you are about to pay on,
pulls out the real terms, and checks them against your own money rules before money moves.

**How it works**

1. Open a checkout, pricing or subscription page and click the Guardrail icon in your toolbar.
2. Press **Check this page** (or click the "Guardrail: check before you pay" button that appears on
   checkout-like pages).
3. Guardrail reads the page's visible text and the options already selected on it — checked boxes,
   radio buttons, dropdown choices — and sends them to your Guardrail server.
4. Your server asks an AI model to pull out the terms, each with a short quote from the page. It
   checks that every quote really appears on the page and drops any that don't.
5. A plain, deterministic rules engine — not the AI — compares the terms with your rules and
   answers:
   - **Allow** — nothing in your rules objects.
   - **Ask me** — something needs your judgement, e.g. a free trial that converts to paid.
   - **Block** — a rule is broken, e.g. the price is over your limit or there's an early-cancellation
     fee.

**What you see**

- The costs: what's due today, the recurring charge, and an estimated first-year total.
- Every reason, sorted Block → Ask → Note, with the page's own words as evidence. A quote that
  can't be found on the page is flagged.
- A note when a page contains text aimed at AI tools, which can be an attempt to hide its terms.
- **Copy summary**, and for free trials a **Trial reminder (.ics)** calendar file so you can cancel
  before it converts.
- **Approve anyway** — if you decide to go ahead despite an Ask or Block, Guardrail logs that
  choice in your activity.

**Your rules**

Set them on your Guardrail server's Rules page: spending limit per purchase, whether subscriptions
are allowed, maximum commitment length, whether early-termination fees are blocked, how much extra
fees are tolerated, and whether trials need a reminder. The defaults are a $100 per-purchase limit,
ask before any subscription, a 1-month maximum commitment, block early-termination fees, block
added fees over 10%, and remind me about trials.

**Private by design**

- Guardrail runs on your own computer. The extension talks only to your Guardrail server
  (`http://localhost:3000` by default).
- Your page text goes to your server, which sends a trimmed copy (at most 24,000 characters) to the
  Fireworks API using your own API key to extract the terms. Nothing is sent to any other service,
  and there are no ads, analytics or trackers.
- The page text is not stored. The activity log keeps the site, the page address without its query
  string, the prices, the verdict and the top reason.
- The extension asks for the fewest permissions it can: it reads a page only when you click
  **Check this page**.

**Before you install**

Guardrail is a local, self-hosted tool for one person. You need to run the Guardrail server from
this project (Node.js 22+ and a Fireworks API key) for the extension to work. It is a guide, not
financial or legal advice: it reads pages with an AI model and can misread them, so always check
the merchant's own terms before you pay.

## Permission justifications

Chrome Web Store review asks for a justification for each permission in `extension/manifest.json`.
Use the text in the right-hand column.

| Permission | What it is used for (justification) |
| --- | --- |
| `activeTab` | Read the current tab's visible text and selected options, only after the user clicks the Guardrail toolbar icon and presses **Check this page** (`extension/popup.js`, `grabActiveTab()`). |
| `scripting` | Inject the page reader `guardrailGrabPage` from `extension/grab.js` into the active tab to read its visible text and already-selected options when the user asks for a check. No script is injected on any other occasion. |
| `storage` | `chrome.storage.sync` saves the user's server address and the on-page reminder on/off switch. `chrome.storage.session` keeps the last verdict per tab so the popup can show it again when reopened, and a one-off pending-check flag. No page data is kept in sync storage. |
| Host permission `http://localhost/*` and `http://127.0.0.1/*` | Talk to the user's own Guardrail server on this computer: `GET /api/health` for the connection status, `POST /api/check` to run a check, and `POST /api/log/approve` when the user chooses **Approve anyway**. Any port is allowed so the server can run on another local port. |
| Optional host permission `http://*/*` and `https://*/*` | Not granted at install. Requested for one host at a time, through Chrome's permission prompt, only if the user enters a non-local server address on the options page (`extension/options.js`, `ensureAccess()`). |
| Content script on `*://*/*checkout*`, `*cart*`, `*basket*`, `*pricing*`, `*subscribe*`, `*subscription*`, `*membership*`, `*billing*`, `*payment*`, `*purchase*`, `*upgrade*`, `*signup*`, `*sign-up*` (case variants for "Checkout" too; localhost excluded) | Show the small "Guardrail: check before you pay" reminder button on pages whose address looks like a checkout, cart or pricing page **and** whose text contains a price and a purchase word. To decide whether to show it, the script reads the page's visible text locally and checks the reminder on/off setting (`extension/content.js`). It sends nothing anywhere. The page's text is sent to the user's server only after the user clicks the reminder or the toolbar icon. The broad URL patterns mean Chrome's install prompt says the extension can read and change data on websites; the script only runs on addresses containing those words and never changes the page except to add its own reminder button. Users can turn the reminder off on the options page. |

**Remote code:** No. All JavaScript is included in the extension package; nothing is fetched or
evaluated from a remote source.

## Data-use disclosures (Privacy practices tab)

These answers match [`PRIVACY.md`](./PRIVACY.md).

### Data the extension handles

| Chrome Web Store category | Handled? | What and when |
| --- | --- | --- |
| Website content | **Yes** | When the user clicks **Check this page** (or the reminder button), the visible text of the current page (up to 150,000 characters) and the labels of already-selected options are sent to the user's Guardrail server and a trimmed copy (up to 24,000 characters) is sent to the Fireworks API to extract terms. The on-page reminder script also reads the page's visible text locally to decide whether to show its button; that text is not transmitted. The full page text is not stored by the extension; the last verdict (including short evidence quotes) is kept in memory-only session storage for the tab and shown again for at most 30 minutes. |
| Web history | **Yes** | The address of the page being checked, with its query string and fragment removed, is sent to the user's Guardrail server and kept in the local activity log. The extension does not request the `history` or `tabs` permissions and does not access browsing history beyond the tab the user is checking. |
| Personally identifiable information | **Yes (incidental)** | The user may type a description of what they are buying ("intent"), which is sent with the check and logged. Page text sent for extraction may incidentally include a name or email address displayed on the page; the extension does not read values typed into form fields. |
| Financial and payment information | **No** | The extension does not collect card numbers, bank details or payment credentials. It reads prices shown on the page (which are stored in the local activity log as numbers) but does not read values typed into payment forms. |
| Authentication information | **No** | Passwords and other credentials are not read or stored. |
| Personal communications | **No** | |
| Health information | **No** | |
| Location | **No** | |
| User activity | **No** | The extension does not record clicks, keystrokes or browsing activity. |

### How the data is used and shared

- **Single purpose only.** Data is used only to check the page the user asked Guardrail to check and
  to keep the user's local rules and activity log.
- **Not sold.** The developer does not sell or transfer data to third parties, and does not use or
  transfer it for purposes unrelated to the single purpose, or to determine creditworthiness or for
  lending.
- **Who receives it:** the user's own Guardrail server on their computer, the Fireworks API (page
  text, intent and the user's own API key — to extract terms), and the merchant's website if the
  user asks the server to fetch a page by URL. No advertising, analytics or other third parties.
- **Local storage:** the server keeps an activity log (last 500 checks) and the user's rules in the
  `data/` folder; the extension keeps two settings in `chrome.storage.sync` and the last verdict per
  tab in memory-only `chrome.storage.session`.

### Certifications

- I certify that the data handled is not sold to third parties, outside of the approved use cases.
- I certify that the data is not used or transferred for purposes that are unrelated to the item's
  single purpose.
- I certify that the data is not used or transferred to determine creditworthiness or for lending
  purposes.

### Privacy policy URL

The dashboard requires a public URL for the privacy policy. Host `docs/PRIVACY.md` at a public URL
before submitting and paste it there. (Not done in this draft.)

## Keywords

guardrail, fine print, checkout, hidden fees, free trial, subscription, recurring charges,
pre-ticked add-ons, early termination fee, spending limit, money rules, purchase check, AI agent,
Fireworks

## Assets

| Asset | Size | Status |
| --- | --- | --- |
| Store icon | 128×128 | `extension/icons/icon128.png` (existing) |
| Small promo tile | 440×280 PNG | `extension/store/promo-tile-440x280.png` |
| Marquee promo tile | 1400×560 PNG | `extension/store/marquee-1400x560.png` |
| Screenshots | 1280×800 or 640×400 | **Still needed** — the dashboard requires at least one; capture the popup showing a real verdict on a checkout page (not produced in this lane) |

Source HTML for both promo images is in `extension/store/` (`promo-tile.html`, `marquee.html`,
`render.py`).
