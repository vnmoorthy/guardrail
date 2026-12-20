You are the reviewer and planner for **Guardrail** (see `BUILD_BRIEF.md`). Do NOT edit application code in this pass.

1. Read `.ralph/TODO.md`, `.ralph/PROGRESS.md`, `git log --oneline -20`, and the code.
2. Actually exercise the product: run `npm run typecheck`, `npm test`, `npm run build`; start the dev server on port 3000 in the background, curl every page and API route, run `npm run mcp:smoke`. Stop any server you started.
3. Review like a hackathon judge and a senior engineer: broken flows, buttons that don't work, bad error handling, security issues (key leakage, SSRF in URL fetch: block localhost/private IPs/file URLs), UX rough edges, inconsistent design, misleading copy, anything that would embarrass us in a 10-minute live demo, and anything that breaks the hackathon rules (fake data, unverified claims, undisclosed AI help).
4. Also verify any item marked `[x]` really works; if not, uncheck it.
5. Append concrete, actionable findings as unchecked items under "## F. Review findings" in `.ralph/TODO.md` (most severe first, each one line with file paths). Don't add vague items.
6. Append a dated "Review" entry to `.ralph/PROGRESS.md` summarising the state and the top risks. If the product is genuinely demo-ready with no significant findings, say so explicitly.
7. Commit the TODO/PROGRESS changes with git. Don't print or commit `.env.local`.
