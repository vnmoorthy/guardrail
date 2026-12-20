import path from "path";
import { guardrailHome } from "./store";

/**
 * Load .env.local when running outside Next.js (MCP server, demo script).
 * Next.js loads it itself; this is a no-op there once the key is set.
 */
export function ensureEnv(): void {
  if (process.env.FIREWORKS_API_KEY) return;
  const file = path.join(guardrailHome(), ".env.local");
  try {
    process.loadEnvFile(file);
  } catch {
    /* no .env.local: the API reports the key as not configured */
  }
}
