# README lane progress

## 2026-12-20 17:10 PST

Rewrote README.md for first-time visitors and judges.

- Honesty fix: replaced the "Built with AI assistance" section with the verified AI disclosure
  (built Dec 20, 2026 by NarasingaMoorthy V and Jason Chen with Claude Code; what was built through
  Fireworks Nexus / Nexus Auto; the three Claude Opus 5.5 build passes and two Claude Fable 5.2
  review passes run on Anthropic's API directly; planning/orchestration in the Claude desktop app;
  runtime GLM 5.3 Flash Ultra-fast with GLM 5.3 Flash fallback). Removed the old sentence claiming
  Nexus routed the coding agent through Fable 5.2.
- Added hero image (docs/hero.png), one-line pitch, verdict screenshot (docs/screenshots), 60-second
  quick start, the three surfaces with the exact `claude mcp add` command, architecture with
  docs/architecture.svg and a Mermaid diagram, how a decision is made, benchmark table copied
  exactly from docs/BENCHMARK.md with its caveats and chart, security/privacy links, project
  structure, tests, limitations, roadmap.
- No badges, users, stars or testimonials.

Commands run and verified in this lane:
- `npm test` — 169 tests in 9 files pass.
- `npm run typecheck` — passes.
- `npm run demo` (isolated temp GUARDRAIL_HOME, live model) — 3/3 expected (827 / 735 / 461 ms).
- `npm run mcp:smoke` (isolated temp GUARDRAIL_HOME, live model) — passes, 5 tools.
- Did not run `npm run build` (other agents may be running dev servers on shared `.next`).
- Checked mcp/server.ts logs source "mcp", displayed as "AI agent" in ActivityLog.tsx.

Notes:
- Playwright e2e is documented honestly as not wired into `npm test` (`@playwright/test` missing
  from devDependencies; last recorded run 16/18 with two mobile tests fixme'd).
- Roadmap is labelled as not built yet.
