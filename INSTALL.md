# Installing Guardrail

> **Guardrail is a single-user app that runs on your own computer. It has no login.** Anyone who can
> reach it can read your activity log and use your Fireworks credits, so **never expose it to the
> internet** or your local network (no port forwarding, tunnels or `0.0.0.0` binds). It listens on
> `127.0.0.1` and refuses requests not addressed to `localhost`. A hosted, multi-user version with
> accounts is on the roadmap.

You need **Node.js 22 or newer** (`node -v`), **git**, and a **Fireworks API key**: create one at
<https://app.fireworks.ai/settings/users/api-keys>. Each check sends the page text to Fireworks and
uses your Fireworks credits.

- [Route 1: setup script (recommended)](#route-1-setup-script-recommended)
- [Route 2: Docker](#route-2-docker)
- [Route 3: manual](#route-3-manual)
- [Connect Claude Code, Claude Desktop and the Chrome extension](#connect-your-agents-and-browser)
- [Updating](#updating) · [Uninstalling](#uninstalling) · [Troubleshooting](#troubleshooting)

## Route 1: setup script (recommended)

```bash
git clone https://github.com/vnmoorthy/guardrail.git
cd guardrail
npm run setup
npm start
```

`npm run setup`:

1. checks your Node version;
2. installs dependencies (`npm ci`);
3. asks for your Fireworks key with hidden input, saves it to `.env.local` readable only by you
   (mode 0600), and checks with Fireworks that it works. It never prints the key, and never replaces
   a key already in `.env.local` without asking;
4. builds the production app;
5. shows the `claude mcp add …` command for Claude Code and runs it only if you answer `y`;
6. prints the next three steps.

Without a terminal (CI, scripts), set the key in the environment and nothing is asked:

```bash
FIREWORKS_API_KEY=fw_... npm run setup        # PowerShell: $env:FIREWORKS_API_KEY="fw_..."; npm run setup
```

`npm start` serves the app on <http://localhost:3000>. Another port: `PORT=3001 npm start`. It tells
you plainly if there's no build, no key, or the port is taken. Open the page, pick an example and
press **Check**.

`npm run doctor` checks everything (Node, dependencies, build, key present and accepted by Fireworks,
port, MCP server starts, data folder writable) and prints a fix for each problem. It never prints the
key. Add `--offline` to skip contacting Fireworks.

## Route 2: Docker

The image runs the web app (checker, rules, activity, and the API the extension uses) as a non-root
user, with your rules and activity log in a named volume. The key is read from the environment when
the container starts; it is never copied into the image (`.dockerignore` excludes `.env*`).

```bash
git clone https://github.com/vnmoorthy/guardrail.git
cd guardrail
echo "FIREWORKS_API_KEY=fw_..." > .env.local && chmod 600 .env.local
docker compose up -d --build                  # http://localhost:3000
```

or without compose:

```bash
docker build -t guardrail:local .
docker run -d --name guardrail -p 127.0.0.1:3000:3000 -e FIREWORKS_API_KEY \
  -v guardrail-data:/app/data guardrail:local
```

The port is published on `127.0.0.1` only; keep it that way. The container binds `0.0.0.0`
internally so Docker can forward the port, and the app still only answers requests addressed to
`localhost`. `docker compose ps` shows the healthcheck (`/api/health`). Compose's `env_file` with
`required: false` needs Docker Compose 2.24 or newer.

The MCP server isn't in the image: agents start it over stdio on your machine. For MCP, also do
Route 1 or 3 (it shares nothing with the container's data volume, so its activity log is separate).

> The Dockerfile has not yet been built and tested by the maintainers; if it fails for you, please
> open an issue with the output.

## Route 3: manual

```bash
git clone https://github.com/vnmoorthy/guardrail.git
cd guardrail
npm ci
cp .env.example .env.local          # set FIREWORKS_API_KEY=… in it, then: chmod 600 .env.local
npm run build
npm start                           # or `npm run dev` for live reload while you work on the code
```

## Connect your agents and browser

The app's **Connect** page (<http://localhost:3000/connect>) shows these commands with your real paths
filled in. Use absolute paths; quote them if they contain spaces.

### Claude Code

```bash
claude mcp add guardrail -- "/path/to/guardrail/node_modules/.bin/tsx" "/path/to/guardrail/mcp/server.ts"
```

On Windows, use Node with tsx's CLI file instead of the `.bin` shim:

```powershell
claude mcp add guardrail -- "C:\Program Files\nodejs\node.exe" "C:\path\to\guardrail\node_modules\tsx\dist\cli.mjs" "C:\path\to\guardrail\mcp\server.ts"
```

`npm run setup` and `npm run doctor` print the exact command for your machine. Restart Claude Code
and ask it to check a purchase; `claude mcp list` should show `guardrail`.

### Claude Desktop

Settings → Developer → Edit Config, merge this into `claude_desktop_config.json`, then restart
Claude Desktop:

```json
{
  "mcpServers": {
    "guardrail": {
      "command": "/path/to/guardrail/node_modules/.bin/tsx",
      "args": ["/path/to/guardrail/mcp/server.ts"]
    }
  }
}
```

(Windows: `"command": "C:\\Program Files\\nodejs\\node.exe"`, `"args": ["C:\\path\\to\\guardrail\\node_modules\\tsx\\dist\\cli.mjs", "C:\\path\\to\\guardrail\\mcp\\server.ts"]`.)

The MCP server finds `.env.local`, your rules and the activity log in the Guardrail folder whatever
directory the agent starts it from. It does not need `npm start` running.

### Chrome extension

1. Keep `npm start` (or Docker) running: the extension talks to `http://localhost:3000`.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the
   `extension/` folder.
3. On another port, set the server address in the extension's options page.

`npm run package:extension` builds `dist/guardrail-extension-<version>.zip` (the store upload; Chrome
doesn't install zips directly in developer mode). Details: [`extension/README.md`](extension/README.md).

## Updating

```bash
cd guardrail
git pull
npm run setup          # reinstalls dependencies if the lockfile changed, keeps your key, rebuilds
```

Then restart `npm start` and Claude Code / Claude Desktop. Docker: `git pull && docker compose up -d --build`.
Your rules and activity log (`data/`, or the `guardrail-data` volume) are kept.

## Uninstalling

```bash
claude mcp remove guardrail                       # Claude Code entry
# Claude Desktop: delete the "guardrail" block from claude_desktop_config.json and restart it
docker compose down --volumes --rmi local         # Docker only: container, data volume and image
rm -rf /path/to/guardrail                         # code, .env.local (your key), data/ (rules, log, owner token)
```

Remove the extension from `chrome://extensions`. To keep your rules, copy `data/rules.json` first.
Revoke the Fireworks key at <https://app.fireworks.ai/settings/users/api-keys> if you no longer need it.

## Troubleshooting

Run `npm run doctor` first: it names the problem and the fix.

| Symptom | Fix |
| --- | --- |
| `Node.js … is too old` | Install Node 22 LTS from <https://nodejs.org> (or `nvm install 22`), then `npm run setup`. |
| `There's no production build yet` | `npm run build` (or `npm run setup`). `npm run dev` works without a build. |
| `Port 3000 is in use by another program` | Stop it, or `PORT=3001 npm start` and set that address in the extension options. |
| `Guardrail is already running` | It's up: open <http://localhost:3000>. |
| Checks say the key isn't configured | `npm run setup`, then restart `npm start` (the server reads `.env.local` at start). |
| `Fireworks rejected the key` | Create a new key and run `npm run setup`; answer `y` to replace it. |
| "Guardrail only answers requests addressed to this computer" | Open it as `http://localhost:3000`, not by IP or hostname. To allow another name on purpose, add it to `GUARDRAIL_ALLOWED_HOSTS` in `.env.local` — only on a machine nobody else can reach. |
| Claude doesn't list `guardrail` | Use absolute paths, restart the client, check `claude mcp list`; `npm run mcp:smoke` starts the server and lists its tools. |
| Extension says the server is offline | Is `npm start` running? Is the address in its options page right? |
| `Can't write to data/` | Make sure you own the Guardrail folder (don't install it with `sudo`). |
| A page can't be read (login, JavaScript, blocked) | Use the extension's "Check this page", or paste the page text into the checker. |
