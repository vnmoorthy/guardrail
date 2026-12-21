import { randomBytes, timingSafeEqual } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { GuardrailError } from "./errors";
import { guardrailHome } from "./store";

/** Parse a JSON request body, turning malformed JSON into a 400. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new GuardrailError("bad_input", "The request body must be valid JSON.");
  }
}

/** First zod issue as a readable sentence, e.g. "monthly_budget_usd: must be positive". */
export function describeIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string; code?: string }[]
): string {
  const i = issues[0];
  if (!i) return "Invalid request.";
  // Our own messages are full sentences meant for people: no field prefix.
  if (i.code === "custom") return i.message;
  const where = i.path.map(String).join(".");
  return where ? `${where}: ${i.message}` : i.message;
}

/** Who sent a request, judged from browser-set headers. */
export type ClientKind = "same-origin" | "extension" | "non-browser";

/**
 * Cross-site request guard for every mutating route. Without it, any website
 * open in the user's browser could POST to http://localhost:3000 as a
 * "simple" request (spending Fireworks credits, resetting rules). Requests
 * must come from the app itself, the Guardrail extension (only on routes that
 * allow it: check and approve) or a non-browser client (no Origin header:
 * curl, scripts). Routes with a body must also send JSON, which forces a CORS
 * preflight that a foreign site or extension cannot pass without permission.
 */
export function assertTrustedRequest(
  request: Request,
  opts: { json?: boolean; extension?: boolean } = {}
): ClientKind {
  assertLocalHost(request);
  const origin = request.headers.get("origin");
  let kind: ClientKind;
  if (origin === "null") {
    throw new GuardrailError("forbidden", "Requests from sandboxed pages aren't allowed.");
  } else if (origin?.startsWith("chrome-extension://")) {
    if (!opts.extension) {
      throw new GuardrailError(
        "forbidden",
        "Browser extensions can only check purchases and record approvals. Change rules in the Guardrail app."
      );
    }
    kind = "extension";
  } else if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      /* malformed Origin: refused below */
    }
    const host = request.headers.get("host");
    if (!originHost || originHost !== host) {
      throw new GuardrailError(
        "forbidden",
        "Requests from other websites aren't allowed. Use the Guardrail app, extension or MCP server."
      );
    }
    kind = "same-origin";
  } else {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") {
      throw new GuardrailError("forbidden", "Requests from other websites aren't allowed.");
    }
    kind = site === "same-origin" ? "same-origin" : "non-browser";
  }
  if (opts.json) requireJson(request);
  return kind;
}

/** Refuse anything but a JSON content type (forces a CORS preflight for cross-site callers). */
export function requireJson(request: Request): void {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type.trim())) {
    throw new GuardrailError("bad_input", "Send the request body as JSON (content-type: application/json).");
  }
}

/** Header a non-browser client sends with the owner token from data/owner-token. */
export const OWNER_TOKEN_HEADER = "x-guardrail-token";

/**
 * Loosening rules, resetting them, clearing the log and approving a blocked
 * purchase are owner actions. The web app (same-origin) needs nothing extra;
 * any other client must send the per-install owner token, so an agent refused
 * by update_rule can't simply curl the API. (Advisory only: a program running
 * as the user can still read the token or edit data/ directly; see README.)
 */
export async function assertOwner(request: Request, kind: ClientKind): Promise<void> {
  if (kind === "same-origin") return;
  const token = await ownerToken(); // creates data/owner-token on first use
  const sent = request.headers.get(OWNER_TOKEN_HEADER) ?? "";
  if (!sent || !safeEqual(sent, token)) {
    throw new GuardrailError(
      "forbidden",
      `This change needs the Guardrail owner. Make it in the Guardrail app, or send the ${OWNER_TOKEN_HEADER} header with the token from data/owner-token.`
    );
  }
}

/** True when the request carries the valid owner token (never throws). */
export async function hasOwnerToken(request: Request): Promise<boolean> {
  const sent = request.headers.get(OWNER_TOKEN_HEADER) ?? "";
  if (!sent) return false;
  try {
    return safeEqual(sent, await ownerToken());
  } catch {
    return false;
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The per-install owner token: random, created once in data/ with mode 0600. */
export async function ownerToken(): Promise<string> {
  const file = path.join(guardrailHome(), "data", "owner-token");
  try {
    const t = (await fs.readFile(file, "utf8")).trim();
    if (t) return t;
  } catch {
    /* not created yet */
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const token = randomBytes(32).toString("hex");
  try {
    await fs.writeFile(file, token + "\n", { mode: 0o600, flag: "wx" });
    return token;
  } catch {
    // Another request created it first.
    return (await fs.readFile(file, "utf8")).trim();
  }
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Hostname of a Host header value, lower-cased, without the port ("[::1]:3000" → "[::1]"). */
export function hostnameOf(hostHeader: string): string {
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    return end === -1 ? h : h.slice(0, end + 1);
  }
  return h.split(":")[0] ?? "";
}

/** Extra hostnames the server may be reached at (GUARDRAIL_ALLOWED_HOSTS, comma-separated). */
function allowedHostnames(): Set<string> {
  const extra = (process.env.GUARDRAIL_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => hostnameOf(h))
    .filter(Boolean);
  return new Set([...LOCAL_HOSTNAMES, ...extra]);
}

/**
 * Guardrail is a personal, local server: refuse any request whose Host header
 * isn't this machine. This stops DNS-rebinding pages (a hostile name that
 * resolves to 127.0.0.1 sends its own Host) and, together with binding to
 * 127.0.0.1, other devices on the same network.
 */
export function assertLocalHost(request: Request): void {
  const host = request.headers.get("host");
  if (!host || !allowedHostnames().has(hostnameOf(host))) {
    throw new GuardrailError(
      "forbidden",
      "Guardrail only answers requests addressed to this computer (localhost). To use another address, add it to GUARDRAIL_ALLOWED_HOSTS."
    );
  }
}
