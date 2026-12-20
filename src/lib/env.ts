import path from "path";

/**
 * Load .env.local when running outside Next.js (MCP server, demo script).
 * Next.js loads it itself; this is a no-op there once the key is set.
 */
export function ensureEnv(): void {
  if (process.env.FIREWORKS_API_KEY) return;
  const candidates = [
    path.join(process.cwd(), ".env.local"),
    path.join(process.cwd(), "..", ".env.local"),
  ];
  for (const file of candidates) {
    try {
      process.loadEnvFile(file);
      if (process.env.FIREWORKS_API_KEY) return;
    } catch {
      /* try next candidate */
    }
  }
}
