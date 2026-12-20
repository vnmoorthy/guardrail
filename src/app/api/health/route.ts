import { ensureEnv } from "@/lib/env";
import { isKeyConfigured, resolveModel } from "@/lib/llm";
import { GUARDRAIL_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

/** Liveness + configuration status. Reports whether a key is set, never the key. */
export async function GET() {
  ensureEnv();
  return Response.json(
    {
      ok: true,
      keyConfigured: isKeyConfigured(),
      model: resolveModel(),
      version: GUARDRAIL_VERSION,
    },
    { headers: { "cache-control": "no-store" } }
  );
}
