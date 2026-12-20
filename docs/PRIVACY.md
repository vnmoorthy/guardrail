# Guardrail privacy policy

_Last updated: December 20, 2026_

Guardrail is a personal policy layer for purchases. It reads the checkout or pricing page you are
on, pulls out the real terms, compares them with your own money rules and answers **Allow**,
**Ask me** or **Block**. This policy says exactly what data that involves, where it goes and how to
delete it. Every claim below cites the file in the project that implements it.

## The short version

- Guardrail runs on your own computer. The web app and API listen on `127.0.0.1` only
  (`package.json`, `"dev": "next dev -H 127.0.0.1"`) and answer only requests addressed to
  `localhost`, `127.0.0.1` or `[::1]` (`src/lib/api.ts`, `assertLocalHost`).
- The only outside service that receives page text is **Fireworks**, the AI provider you configure
  with your own API key, and only so it can extract the terms (`src/lib/llm.ts`).
- Guardrail has no accounts, no analytics, no trackers, no ads, and it does not sell data. There is
  no code in the project that sends anything to an advertising or analytics service.
- What is kept on disk is a small activity log and your rule settings in the `data/` folder
  (`src/lib/store.ts`). The page text itself is not stored.
- You can delete everything locally in a few clicks (see [How to delete your data](#how-to-delete-your-data)).

## What data is sent, and where

### 1. From the Chrome extension to your Guardrail server

When you open the extension and press **Check this page** (or click the on-page
"Guardrail: check before you pay" button), the extension reads the active tab and sends a
`POST /api/check` request to the server address in its settings, `http://localhost:3000` by
default (`extension/popup.js`, `runCheck()`; `extension/shared.js`, `DEFAULTS.apiBase`). The request
contains:

| Field | What it is | Where it comes from |
| --- | --- | --- |
| `pageText` | The page's visible text, up to 150,000 characters, plus the labels of checkboxes, radio buttons, ARIA switches and dropdown options that are already selected | `extension/grab.js`, `guardrailGrabPage()` |
| `url` | The page address with its query string and fragment removed, and never longer than 2,048 characters | `extension/shared.js`, `cleanPageUrl()` |
| `intent` | Optional — only what you type into "What are you buying?" (max 500 characters) | `extension/popup.js`, `runCheck()` |
| `source` | The fixed string `"extension"` | `extension/popup.js` |

Text typed into form fields (names, email addresses, card numbers) is **not** read: the reader uses
the page's rendered text and the labels of selected options, not input values
(`extension/grab.js`, lines 10–81).

Before you press Check, the extension sends nothing. The on-page reminder script checks the page's
own text locally to decide whether to show its button (see
[What the extension keeps in your browser](#2-what-the-extension-keeps-in-your-browser)).

### 2. From the web app or an AI agent to your Guardrail server

- **Web app:** when you paste page text or enter a URL on the web app, your browser sends it to the
  same local server (`POST /api/check`, `src/app/api/check/route.ts`). The result stays in the
  page's memory; nothing is written to browser storage except your light/dark theme choice
  (`src/components/ThemeToggle.tsx`, `localStorage` key `guardrail-theme`). There are no cookies.
- **MCP server** (Claude Code / Claude Desktop): the agent calls Guardrail's tools over stdio on
  your computer. The MCP server calls the same `runCheck()` code in-process
  (`mcp/server.ts`, lines 14, 110, 138), so a page URL or page text the agent passes is handled
  exactly like a check from the web app, and logged with `source: "mcp"`.

### 3. From your Guardrail server to the merchant's website (URL checks only)

If a check is given a URL and no page text, the server downloads that public page itself
(`src/lib/extract.ts`, `fetchPage()`). The merchant's web server therefore sees a request from
your computer with a browser-like User-Agent, a 10-second timeout, a 2 MB size cap and at most five
redirects. Guardrail refuses local, private-network and cloud-metadata addresses, checks every
redirect hop, and only uses ports 80 and 443 (`src/lib/netguard.ts`, `assertPublicUrl()`). This
request carries no API key and no Guardrail data — it is an ordinary page fetch.

### 4. From your Guardrail server to Fireworks

To pull the terms out of the page, the server sends one chat-completion request to
`https://api.fireworks.ai/inference/v1/chat/completions` using the `FIREWORKS_API_KEY` from your
own `.env.local` file (`src/lib/llm.ts`, lines 4 and 92–112; key loaded in `src/lib/env.ts`).

Fireworks receives:

- the extraction instructions (a fixed system prompt, `src/lib/llm.ts`, `SYSTEM_PROMPT`);
- the page text, **trimmed to at most 24,000 characters** before it is sent
  (`src/lib/extract.ts`, `trimForLlm()`; `src/lib/check.ts`, line 73);
- your `intent` text, if you entered one (`src/lib/llm.ts`, line 88);
- your Fireworks API key, as the `Authorization` header.

Fireworks does **not** receive your rules, your activity log, your other pages or your browsing
history. If no API key is configured, no request is made and the check stops with a message
(`src/lib/llm.ts`, `extractTerms()`). A check may make up to two requests to Fireworks (one retry
on a timeout, rate limit or malformed answer, `src/lib/llm.ts`, lines 183–190); an MCP
`compare_options` call makes one check per URL (`mcp/server.ts`, line 138).

Everything after that — checking that each quote really appears on the page, applying your rules
and choosing Allow / Ask me / Block — happens locally and is never sent anywhere
(`src/lib/evidence.ts`, `src/lib/rules-engine.ts`, `src/lib/check.ts`).

**What Fireworks does with the text it receives is governed by Fireworks' own terms and privacy
policy for your Fireworks account, not by Guardrail.** Guardrail cannot see, control or delete what
Fireworks keeps. Read Fireworks' policy before pointing Guardrail at pages that contain personal
information.

## What is stored on your computer

### 1. The `data/` folder next to the server

The server writes two files to `data/` in the Guardrail folder (or under `GUARDRAIL_HOME` if set —
`src/lib/store.ts`, `guardrailHome()`). The whole folder is gitignored (`.gitignore`, `data/`).

**`data/activity_log.json`** — one entry per check, plus one per "Approve anyway" override
(`src/lib/store.ts`, `LogEntrySchema`, `appendLog()`, `approveOverride()`; written from
`src/lib/check.ts`, lines 94–109). Each entry contains:

- a random ID (`id`) and the time of the check (`timestamp`);
- `kind` (`check` or `override`) and `source` (`web`, `extension`, `mcp` or `demo`);
- the verdict (`ALLOW`, `ASK` or `BLOCK`);
- the site's hostname (`site`) and the page address **without its query string or fragment**
  (`url`; `src/lib/check.ts`, `stripQueryAndHash()`, and `extension/shared.js`, `cleanPageUrl()`);
- your `intent` text, if you entered one;
- the prices and billing period Guardrail extracted (`price_today`, `recurring_price`,
  `billing_period`, `currency`);
- `top_reason`: the single most important rule message, e.g. "Costs $22.99 a month — above your
  spending limit…" (`src/lib/rules-engine.ts`);
- how long the check took (`latency_ms`) and which model ran (`model`); for an override, the ID of
  the check it approves (`override_of`).

The log does **not** store the page text or the evidence quotes (`src/lib/store.ts`, comment above
`readLog()`; `src/lib/check.ts`, lines 94–109). Note that `top_reason` is a sentence built from the
extracted terms, so it can include short names or descriptions taken from the page — for example a
pre-selected add-on's name or the model's one-line description of a trial
(`src/lib/rules-engine.ts`, lines 138, 148, 189).

Entries are capped at the **500 most recent** (`MAX_LOG_ENTRIES` in `src/lib/store.ts`) and are not
deleted automatically after a set time. Entries already in the file are never rewritten, so a log
written by an earlier version of Guardrail may contain older entries with a full URL that still had
its query string.

**`data/rules.json`** — your six rule settings: spending limit per purchase, whether subscriptions
are allowed, maximum commitment in months, whether early-termination fees are blocked, the maximum
added-fee percentage, and whether trials need a reminder (`src/lib/store.ts`, `DEFAULT_RULES`,
`saveRules()`). The tracked `rules.json` file holds the defaults and is never written to.

While a file is being saved, Guardrail briefly creates a `*.tmp` file and a `*.lock` file next to
it and removes them afterwards (`src/lib/store.ts`, `writeJsonAtomic()`, `withFileLock()`).

### 2. What the extension keeps in your browser

- **Settings (`chrome.storage.sync`):** only two values — `apiBase` (your Guardrail server
  address, default `http://localhost:3000`) and `showPill` (whether the on-page reminder is on)
  (`extension/shared.js`, `DEFAULTS`, `getSettings()`, `saveSettings()`). No page data is stored
  here. If you have Chrome Sync turned on, Chrome may sync these two settings through your Google
  account under Chrome's own policies.
- **Last verdict (`chrome.storage.session`):** the most recent verdict for each tab, so the popup
  can show it again when reopened (`extension/popup.js`, lines 313–315 and 598–606). It holds the
  check result (which includes the extracted terms and evidence quotes), the page title, the tab's
  URL, your intent and the time. It is only shown again if the tab is still on the same URL and
  less than 30 minutes have passed. Session storage lives in memory, is never written to disk by
  the extension, and is cleared when the browser closes.
- **Pending check (`chrome.storage.session`):** when you click the on-page reminder, the extension
  records the tab ID and time so the popup can run the check straight away; it is removed as soon
  as the popup reads it (`extension/background.js`, line 8; `extension/popup.js`, lines 612–613).
- **Files you ask for:** "Trial reminder (.ics)" saves a calendar file to your Downloads folder
  (`extension/shared.js`, `downloadText()`; `extension/popup.js`, `downloadReminder()`), and "Copy
  summary" puts the verdict text on your clipboard. Both happen only when you click them.

**The on-page reminder script.** To decide whether to show its button, a small content script runs
on http and https pages whose address contains words like `checkout`, `cart`, `pricing`,
`subscribe`, `billing`, `payment`, `purchase`, `upgrade` or `signup` (`extension/manifest.json`,
`content_scripts`; localhost is excluded). On those pages it reads up to 60,000 characters of the
page's visible text and checks locally for a price and a purchase word, and it reads the `showPill`
setting (`extension/content.js`, lines 24–33 and 103–112). It sends nothing to the server or
anywhere else. Data leaves the page only after you click the reminder or the toolbar icon
(`extension/content.js`, lines 1–4, 82–95).

### 3. Your API key

`FIREWORKS_API_KEY` lives in plain text in `.env.local` in the Guardrail folder, which is
gitignored (`.gitignore`). It is sent only to Fireworks as the `Authorization` header
(`src/lib/llm.ts`). The `/api/health` endpoint reports whether a key is set, never the key itself
(`src/app/api/health/route.ts`).

## What Guardrail does not do

- It does not sell, rent or share your data with data brokers, advertisers or anyone else. The only
  recipients of any data are the Fireworks API (page text, intent, your key — as described above),
  the merchant's website when the server fetches a page you asked it to check, and your own local
  server.
- It has no ads, no analytics, no crash reporting, no tracking pixels and no third-party scripts.
  The web app loads no external fonts, scripts or images (`src/app/layout.tsx`).
- It does not collect your name, email address, payment card details, bank details, passwords,
  contacts or location. It does not link to your bank or make purchases.
- It does not read text you type into web forms (`extension/grab.js`).
- It does not encrypt the files in `data/` or `.env.local`; they are ordinary files protected by
  your computer's user account and disk security. Keep that in mind on a shared machine.

## Retention

| Data | Kept | Where |
| --- | --- | --- |
| Activity log | Last 500 entries, until you clear the log or delete the file | `data/activity_log.json` |
| Your rules | Until you reset them or delete the file | `data/rules.json` |
| Extension settings | Until you change them or remove the extension | `chrome.storage.sync` |
| Last verdict / pending check | Until the browser closes (verdict shown again for at most 30 minutes) | `chrome.storage.session` |
| Theme choice | Until you clear site data | Browser `localStorage` |
| Fireworks API key | Until you delete `.env.local` | `.env.local` |
| Page text sent to Fireworks | Controlled by Fireworks under its own policy | Fireworks' systems |

## How to delete your data

**Activity log**
- In the web app, open the Activity page and choose **Clear log** (two-step confirm). This calls
  `DELETE /api/log` (`src/components/ActivityLog.tsx`, `clear()`), which writes an empty list to
  `data/activity_log.json` (`src/lib/store.ts`, `clearLog()`).
- Or from a terminal: `curl -X DELETE http://localhost:3000/api/log`.
- Or stop the server and delete `data/activity_log.json`.

**Rules**
- In the web app, open the Rules page and choose **Reset to defaults** (`POST /api/rules/reset`,
  `src/lib/store.ts`, `resetRules()`), or stop the server and delete `data/rules.json`.

**Everything on the server**
- Stop `npm run dev`, then delete the `data/` folder and `.env.local`. Nothing else in the project
  holds your data.

**Extension**
- Remove Guardrail in `chrome://extensions`. Chrome deletes the extension's local storage with it
  (Chrome Sync may keep a copy of the two settings in your Google account under Chrome's policies).
- Close the browser to clear the in-memory session storage.
- Clear site data for `localhost` in your browser if you want to remove the saved theme choice.

**Fireworks**
- Guardrail cannot delete anything from Fireworks. Manage or delete data in your Fireworks account
  through Fireworks' own settings and privacy policy.

Uninstalling the extension does not delete the `data/` folder — it lives in the Guardrail project
folder on your computer and must be deleted there.

## Security of the local server

The server binds to `127.0.0.1` and refuses any request whose `Host` header is not `localhost`,
`127.0.0.1` or `[::1]` (or a name you explicitly list in `GUARDRAIL_ALLOWED_HOSTS`)
(`src/lib/api.ts`, `assertLocalHost()`). Requests that change something — running a check,
changing rules, clearing or approving in the log — are refused if they come from another website;
the web app, the Chrome extension and non-browser clients such as the MCP server are allowed
(`src/lib/api.ts`, `assertTrustedRequest()`).

## Changes to this policy

This policy describes Guardrail as built on the date above. If the code changes what data it
handles, this document should be updated in the same change. The code cited here is the source of
truth.

## Contact

Guardrail is a local, self-hosted project. Questions or requests about this policy can be raised
through the project's repository.
