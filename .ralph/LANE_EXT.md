You are a parallel build lane for **Guardrail** (read `BUILD_BRIEF.md`, `.ralph/TODO.md`, `.ralph/PROGRESS.md`). Other agents are working at the same time on other parts of this repo.

YOUR SCOPE: only the Chrome extension — items D1–D4 in `.ralph/TODO.md`. Edit ONLY files inside `extension/` (you may read anything). The web app (src/app) is being redesigned by another agent right now; don't touch it. Use the existing API: `POST /api/check` (send `source: "extension"`, `url`, `pageText`), `POST /api/log/approve`, `GET /api/health`; `src/lib/ics.ts` shows the .ics format (port the logic into the extension).

Quality bar: looks and feels like a polished consumer product (clean, trustworthy, ALLOW green / ASK amber / BLOCK red, light+dark), every button works, good loading/error/key-missing states, minimal permissions, MV3 with icons 16/48/128 (generate PNGs with a small node script if needed).

Verify: validate manifest JSON, lint the JS (`node --check`), and if possible test the API calls the popup makes with curl against a dev server you start on port 3200 (`npx next dev -p 3200`) and stop afterwards. Don't use port 3000 (another agent uses it).

When done: DON'T edit `.ralph/TODO.md`. Write your results to `.ralph/PROGRESS-ext.md` (what's done/verified per D item, what's left). Commit only your files: `git add extension .ralph/PROGRESS-ext.md && git commit -m "..." -- extension .ralph/PROGRESS-ext.md` (if git's index.lock is busy, wait a few seconds and retry). Never print or commit `.env.local`. Don't ask questions, don't push or publish anything.
