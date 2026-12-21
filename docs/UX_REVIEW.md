# UX review: Guardrail web app

Reviewed on 20 Dec 2026 (about 7:05 to 7:15 PM PST) on `main` at commit `9ac629f`. Both `cost-receipt` and the ADT consistency work were already merged.

How I looked: `npm ci`, `npm run build`, `npm start` with no Fireworks key. I opened `/`, `/rules`, `/activity` and `/connect` in headless Chromium at 1440x900 and 390x844, in light and dark: 16 views, plus 4 full page shots of `/`. I also read `src/components/` and `src/app/`.

Not reviewed: a live verdict card. Without a key the app cannot run a check, so I only saw the saved ADT replay on the home page.

## The 5 second test

A first-time visitor at 1440x900 sees the headline, the long paragraph and the BLOCK receipt on the right.

| Question | Answer today | Why |
| --- | --- | --- |
| What is it? | Mostly yes | The BLOCK stamp and the quoted fine print on the right do the work. The headline alone reads like a spending limit tool. |
| Who is it for? | Partly | Only a small chip above the headline mentions "your agent". Nothing names the user, such as people who let AI agents buy things. |
| What do I click? | No | The "Check before I pay" button is below the fold. The saved examples are even lower. |

Measured at 1440x900 with no key (`getBoundingClientRect`, top to bottom in px):

| Element | Position |
| --- | --- |
| Headline (4 lines) | 141 to 408 |
| "No key" banner | 594 to 707 |
| "Check before I pay" button | 986 to 1034 |
| "Or run a saved real page" heading | 1123 |

With a key (as in the demo video) the banner is gone. I estimate the button then sits at about 857 to 905, right on the fold. That is an estimate, not a measurement.

At 390x844 the button is at 944 px and the replay starts at 1085 px, so the first phone screen is text only. No page has horizontal overflow at either size.

## Improvements, ranked by effect on a judge watching a 4 minute video

Each one is a small, local change. None needs new data or a new dependency.

### 1. TOP 3: The headline sells limits, not terms

Problem: "Your money rules, enforced on every AI agent." sounds like a spending cap. Spending caps are what payment tools already sell (see `docs/COMPETITORS.md`). The pitch line, "Payment tools cap how much an agent spends. Guardrail checks what you're agreeing to.", appears nowhere on the site.

Change, in `src/app/page.tsx`:
- `<h1>` text: `Check what you're agreeing to before any agent pays.`
- The chip above it: `Payment tools cap how much an agent spends. Guardrail checks the terms.`

Risk: low, text only. `tests/e2e/home.spec.ts` matches the old headline, so update it in the same commit. `src/app/opengraph-image.tsx`, `src/app/layout.tsx` (page title), the README and `docs/hero.png` keep the old line. Change the first two as well, or accept the mismatch for tonight.

### 2. TOP 3: The main button is below the fold on a laptop screen

Problem: the headline takes 4 lines at `xl:text-[4.25rem]`, and the paragraph takes 5 more. A judge sees no button and no examples on the first screen.

Change, in `src/app/page.tsx`:
- h1 classes: `sm:text-6xl xl:text-[4.25rem]` to `sm:text-5xl xl:text-[3.5rem]`.
- Cut the paragraph to two sentences: `It reads the checkout page before your agent pays and finds the trials, lock-ins and added fees. Then it answers Allow, Ask me or Block, with quotes from the page as proof.` Keep the coloured Allow, Ask me and Block spans.

Risk: low, visual only. Check 1024 px and 390 px after the change.

### 3. TOP 3: Speed and cost, the Fireworks story, are not on the first screen

Problem: the replay footer says "read by the model in 0.95 s" but shows no cost. The cost comparison only appears on `/activity` (`src/components/ActivityLog.tsx`). The strongest number in `docs/SAVINGS.md` is not visible where judges look first: the ADT check costs $0.0005 on Fireworks, and the same tokens would cost $0.032 at Claude Fable 5.2 list prices.

Change, in `src/components/home/CheckpointReplay.tsx`: add the saved check's cost to the footer line, for example `· $0.0005 on Fireworks`. Take the figure from the ADT row of `docs/SAVINGS.md`, and put the source in a code comment next to it.

Risk: low, but the number must match `docs/SAVINGS.md` exactly. Note that $0.0005 is the ADT row and $0.033 is the mean over all checks (mean Fireworks cost $0.00043). Do not pair numbers from different rows, and do not add a "times cheaper" claim unless it is copied from that file.

### 4. The "no key" instructions point to the wrong command

Problem: the README quick start says `npm run setup`, then `npm start`. The app says to add `FIREWORKS_API_KEY` to `.env.local` and restart `npm run dev`. A judge who clones the repo gets two different stories.

Change: replace the text in `src/components/Checker.tsx` (the banner at lines 201 to 208, and the network error at line 100) and `src/components/ConnectGuide.tsx` (lines 184 and 205) with: `Run npm run setup to add your Fireworks key, then start Guardrail again with npm start.`

Risk: low, text only. Search `tests/` for the old strings first.

### 5. Activity looks empty in a fresh install

Problem: `/activity` opens on "No checks yet" with five zero filters and a "Clear log" button for an empty log. That page holds the cost comparison, so an empty log hides the best numbers.

Change, in `src/components/ActivityLog.tsx`: hide "Clear log" and the filter row when the log is empty. For the video, run the three saved examples before recording so the page has real entries. Do not add fake entries.

Risk: low. Check that the filters come back after the first check.

### 6. On a phone the proof comes after the form

Problem: at 390x844 the first screen is headline, paragraph and banner. The BLOCK replay starts at 1085 px.

Change: improvement 2 already shortens the text. If there is time, in `src/app/page.tsx` give the h1 `text-[2.25rem]` instead of `text-[2.6rem]` on the smallest screens.

Risk: low. Low effect on a desktop video, which is why it ranks here.

### 7. Connect page tabs are cut off on a phone

Problem: at 390 px the step 3 tabs read "Claude Code, Claude Desktop, Chrom", with no hint that the row scrolls.

Change, in `src/components/ConnectGuide.tsx`: add `flex-wrap` to the tab list, or shorten the labels to `Claude Code`, `Desktop` and `Chrome`.

Risk: low. Check that the selected tab style still looks right when the row wraps.

## What already works

- The saved ADT replay is the best thing on the site. It shows the request, the quotes, the rules that fired and the stamp, and it says "Replay of a real check".
- "What Guardrail can't do" on the home page is honest and specific. Keep it.
- The rules page's "In plain words" box turns settings into one readable sentence.
- Dark mode is consistent on all four pages, and no page overflows sideways.
