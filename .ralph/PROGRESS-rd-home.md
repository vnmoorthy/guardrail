# Redesign lane: home page (rd-home)

## Commits
1. `883ffb2` — design tokens and shared primitives (first commit, inside 6 min). Warm paper + ink-green palette; every existing token name kept (`--bg`, `--surface`, `--brand`, `--allow/ask/block[-soft|-line]`, …). New tokens: `--ink*`, `--paper*`, `--highlight*`, `--shadow-lg` (Tailwind: `bg-ink`, `text-ink-fg`, `bg-paper`, `shadow-lift`, …). New classes: `.btn-brand`, `.btn-lg`, `.card-lift`, `.surface-ink`, `.eyebrow`, `.num`, `.receipt` (torn edge), `.receipt-rule`, `.hl` / `.hl-block` / `.hl-anim.is-on` (highlighter), `.stamp` + `.stamp-allow|ask|block`, `.animate-stamp|scan|fill`. Components: `src/components/ui/Stamp.tsx`, `src/components/ui/Receipt.tsx`.
2. Home redesign (this commit).

## What changed
- **Hero** (`page.tsx`, `Checker.tsx`): headline + the real checker on the left, **checkpoint replay** on the right (`src/components/home/CheckpointReplay.tsx`). The replay uses `src/components/home/adt-replay.ts`, saved verbatim from a real `/api/check` run of the ADT example on an isolated server (BLOCK, 771 ms, $599 today, $1,148.89 first year). Labelled "Replay of a real check". Steps: agent request → receipt → highlighter sweeps the three quotes with rule tags → totals → Block stamp lands. Opacity-only (no layout shift); reduced motion shows the final state; Replay button.
- **Above the fold at 1440×900**: URL field and "Check before I pay" are inside 900px (e2e-tested).
- **Example cards**: merchant, category, what the page advertises (quoted from the saved text), "See what it hides". Accessible name: `<title> — see what it hides` (contains ADT / Coursera / Pragmatic Programmer).
- **Verdict card** (`VerdictCard.tsx`): the h2 `#verdict-title` is now the stamp (text still exactly Allow / Ask me / Block). One plain-English sentence (top reason, plus "N more rules flagged"). "The price you see vs the first-year cost" bars, with a count-up and a "~N× the price on the page" note. Rules that fired, listed in the header. Quotes as highlighted fine print on paper. Actions: one primary button (Download trial reminder when there's a trial, otherwise Check another), Copy summary secondary, Approve anyway as a ghost button. Every button name kept.
- **States**: loading card with live timer, check steps (fetch/read vs paste) and a scanning receipt; "still working" after 6 s. Errors get a "Try again" button for retryable codes; empty-input errors show inline in the form. Key-missing banner kept and reworded.
- **Below the fold**: how it works as three receipts (quotes → rules failing → stamps); the agent story with the real MCP prompt (DEMO.md §3) and the tool result rendered in `mcp/server.ts`'s format from the saved ADT result; where it works; "What Guardrail can't do" (4 honest limits); a closing call to action.
- Nav/footer widened to `max-w-6xl` to match the home page. **Note for the pages lane:** pages still on `max-w-5xl` are 64px narrower than the nav.
- No `motion` dependency added. CSS was enough.

## Verification
- `npm run typecheck`: clean. `npx vitest run`: 200/200 passed.
- e2e on an isolated copy (port 3500, own `data/`, Playwright 1.65.1): home.spec 6/6, verdict-actions 4/4, pages 8/9.
  - **Failing: `pages.spec` "connect page … copy buttons"**. The other lane's uncommitted Connect rework moved the "Test prompt" copy block out of the Claude Code tab. I left it for the pages lane, since I don't own the Connect UI.
- `helpers.resetServer` now sends the app's own Origin + JSON. The (uncommitted) owner-token hardening in `src/app/api/*` refuses resets from non-browser clients.
- Screenshots checked at 1440 light/dark, 768, 375 dark. No horizontal scroll at 375/390.
