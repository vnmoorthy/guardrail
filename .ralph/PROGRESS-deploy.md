# Deployability lane — progress (2026-12-20)

## Proof: fresh clone → first successful check
Measured on this Mac (Node 24.22.2, npm 11.19.1, warm npm cache) in a fresh `git clone` at
`/tmp/gr deploy/timed run` (path with a space), port 3414, key from a symlinked `.env.local`
(the symlink was removed afterwards; the key was never printed or copied):

| Step | Time |
| --- | --- |
| `git clone` + `npm run setup` (npm ci, key check with Fireworks, production build) | 62 s |
| `npm start` until `/api/health` answered | 1 s |
| First check (`POST /api/check`, PragProg example text) → **ALLOW**, live model, 714 ms model latency | 1 s |
| **Total** | **64 s** |

Not counted: reading the README and creating a Fireworks key (a human step), and a cold npm cache
(expect more time on the install). The interactive key prompt (hidden input) was not exercised by a
human in this run; the non-interactive path and the unit tests were.

## Done
- `npm run setup` (scripts/setup.mjs): Node ≥22 check, `npm ci` (skipped when up to date), key from
  env / existing .env.local / hidden prompt with link, writes .env.local 0600 via .env.example,
  never overwrites a different key without a y/N (non-TTY: never), tightens an existing world-readable
  .env.local to 0600, checks the key with `GET /inference/v1/models` (no model call), builds, shows the
  `claude mcp add` command and runs it only on an explicit `y` in a terminal, prints 3 next steps.
- `npm start` (scripts/start.mjs): `next start -H 127.0.0.1 -p $PORT` (default 3000); clear messages
  for no deps, no build, port taken by Guardrail (exits 0 with the URL) or by another program, no key
  (warning; app still runs). Verified all four paths on ports 3412/3413.
- `npm run doctor` (scripts/doctor.mjs): Node, deps, build, key present + file mode + accepted, port,
  MCP server answers `initialize`, data/ writable; fix line per failure; never prints the key;
  `--offline`. Verified in both clones.
- `npm run package:extension`: dependency-free zip writer (scripts/lib.mjs) →
  dist/guardrail-extension-0.2.0.zip, 17 files, `unzip -t` clean, tools/ and store/ excluded; dist/ gitignored.
- tests/scripts.test.ts: 11 tests (env parsing/editing, 0600 write, key-check mapping, port check,
  shell quoting with spaces, CRC-32, zip round trip, extension package contents, non-interactive setup
  in a folder with spaces: key written 0600, never printed, not overwritten, mode tightened).
- Full unit suite in the fresh clone: 237/237 pass; typecheck passes; `npm run build` passes.
- CI (.github/workflows/ci.yml): Node 22, `permissions: contents: read`, actions pinned to SHAs
  (checkout v4.3.0 08eba0b…, setup-node v4.4.0 49933ea…, verified with `git ls-remote`),
  `persist-credentials: false`, empty FIREWORKS_API_KEY, npm ci → typecheck → test → build →
  package:extension. Not yet run on GitHub (nothing pushed).
- Docker: Dockerfile (multi-stage node:22-bookworm-slim, `npm prune --omit=dev`, non-root `node`
  user, /app/data volume, HEALTHCHECK on /api/health, key only at run time), .dockerignore (excludes
  .env*, data/), docker-compose.yml (127.0.0.1:3000 only, env_file .env.local optional, cap_drop ALL,
  no-new-privileges). Host-header check unchanged.
- INSTALL.md, CONTRIBUTING.md, issue templates (bug, wrong verdict), README quick start
  (clone → `npm run setup` → `npm start`), tests table, License section linking MIT.
- package.json: start/setup/doctor/package:extension scripts, engines node >=22, license, repository,
  keywords, devDependency @playwright/test ^1.66.1 (lockfile updated in the clone, copied back; not
  installed in the owner's folder — run `npm install` there to get it).

## Not done / caveats
- **Docker image NOT built**: Docker isn't running on this machine. INSTALL.md says the Dockerfile
  hasn't been built and tested yet. Risk to check first: `next start` loading next.config.ts after
  `npm prune --omit=dev` (TypeScript removed).
- **Owner's `.env.local` is mode 644** (doctor flagged it through the symlink). I did not change it.
  Fix: `chmod 600 .env.local` (or run `npm run setup`, which now tightens it).
- playwright.config.ts still starts with `// @ts-nocheck -- @playwright/test is not in devDependencies
  yet`; it is now. That file is outside this lane, so the line was left in place.
- README's extension section still says "Keep `npm run dev` running"; `npm start` works too. Outside
  the sections this lane may edit.
- The Windows paths (node + tsx/dist/cli.mjs for MCP, quoting with "", `shell: true` for npm/claude)
  were written for Windows but not run on Windows.

## ⚠ Lockfile conflict to resolve before the next commit of package*.json
After this lane's commits, another lane added `tldts` in the working tree and its `npm install`
rewrote package-lock.json from the owner's node_modules, **dropping `@playwright/test`** while
package.json still lists it. If committed as is, `npm ci` (CI, `npm run setup`, Docker) will fail
with "package.json and package-lock.json are not in sync". Fix in the owner's folder (not `npm ci`):
`npm install` — it re-adds @playwright/test and keeps tldts — then commit both files together.
I left those uncommitted changes untouched.
