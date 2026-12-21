# Security lane — progress

All six findings fixed, each covered by `tests/security.test.ts` (fails to load/pass without the fixes).

1. MCP checks read the URL themselves; agent-supplied text is a fallback only (fetch failed / no price),
   never ALLOW, labelled "text supplied by the agent" in result and log (`src/lib/check.ts`).
2. MCP output withholds AI-directed page text, flattens quotes to one line, marks them untrusted
   (`src/lib/mcp-format.ts`, used by `mcp/server.ts`).
3. Owner token (`data/owner-token`, 0600, random, gitignored, never returned/logged) required from
   non-browser clients to loosen rules, reset, clear the log or approve. Web app (same-origin) unchanged;
   tightening from scripts still allowed. README states Guardrail is advisory.
4. Security headers on every path (`next.config.ts`, `src/lib/security-headers.ts`).
5. Extension origins limited to check/health/approve; reset and log clearing need JSON from
   non-same-origin clients.
6. Page fetch connects to the checked address (`pinnedFetch` in `src/lib/extract.ts`); 6to4 and
   local-use NAT64 ranges refused (`src/lib/netguard.ts`).

Verified: `npm run typecheck` clean; `npm test` 200/200; `npm run demo` 3/3; `npm run mcp:smoke` passed;
`extension/tools/e2e.mjs` all PASS against an isolated copy on port 3510 (3500 was in use by another lane);
headers seen on the isolated server. DEMO.md home paths replaced with /path/to/guardrail.
