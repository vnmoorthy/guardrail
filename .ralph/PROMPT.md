You are one iteration of a build loop for **Guardrail** (read `BUILD_BRIEF.md` for the product). The working directory is the repo root.

Each iteration:
1. Read `.ralph/TODO.md` (the checklist) and `.ralph/PROGRESS.md` (notes from earlier iterations, if any). Look at the current code before changing it.
2. Pick the most important unchecked items you can finish and VERIFY in this iteration (aim for several). Section order matters: A before B/C/D, E last, but section F (review findings) items are high priority.
3. Implement them properly. Quality bar: a funded consumer product. No placeholder text, no fake data, no dead buttons, no TODO comments left in code.
4. Verify by running things: `npm run typecheck`, `npm test`, `npm run build`, start the dev server on port 3000 in the background and curl the endpoints/pages, run smoke scripts. Stop any server you started before you finish.
5. Update `.ralph/TODO.md` (`[x]` only if verified, `[!] reason` if blocked) and append a short dated entry to `.ralph/PROGRESS.md`: what you did, how you verified it, what's next.
6. Commit your work with git (`git add -A && git commit -m "..."`), message in imperative mood. Never commit `.env.local` or any key.

Hard rules:
- `FIREWORKS_API_KEY` lives in `.env.local`. Check only whether it is non-empty; never print, log, echo or commit it. If it's empty, skip live-LLM verification, mark those parts `[!] needs key`, and keep going with everything else (UI states for "key missing" must look good).
- Don't ask questions; nobody is watching this iteration. Make sensible decisions and note them in PROGRESS.md.
- Don't create GitHub repos, push, deploy, or publish anything.
- Don't invent page content, statistics or testimonials. Product copy must be truthful.
- Keep the app runnable at all times; if you break something, fix it before you finish.
- When every item is `[x]` or `[!]`, write `ALL_DONE` as the last line of `.ralph/PROGRESS.md`.
