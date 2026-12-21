import { GuardrailError } from "./errors";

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
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
): string {
  const i = issues[0];
  if (!i) return "Invalid request.";
  const where = i.path.map(String).join(".");
  return where ? `${where}: ${i.message}` : i.message;
}

/**
 * Cross-site request guard for every mutating route. Without it, any website
 * open in the user's browser could POST to http://localhost:3000 as a
 * "simple" request (spending Fireworks credits, resetting rules). Requests
 * must come from the app itself, the Guardrail extension, or a non-browser
 * client (no Origin header: curl, scripts). Routes with a body must also send
 * JSON, which forces a CORS preflight that a foreign site cannot pass.
 */
export function assertTrustedRequest(request: Request, opts: { json?: boolean } = {}): void {
  assertLocalHost(request);
  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && !origin.startsWith("chrome-extension://")) {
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
  } else if (origin === "null") {
    throw new GuardrailError("forbidden", "Requests from sandboxed pages aren't allowed.");
  }
  if (opts.json) {
    const type = request.headers.get("content-type") ?? "";
    if (!/^application\/json\b/i.test(type.trim())) {
      throw new GuardrailError("bad_input", "Send the request body as JSON (content-type: application/json).");
    }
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
