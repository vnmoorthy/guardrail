import { z } from "zod";
import { assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { markDeclined } from "@/lib/store";

export const dynamic = "force-dynamic";

const DeclineSchema = z
  .object({
    id: z.string().min(1, "id of the check is required").max(100),
    declined: z.boolean(),
  })
  .strict();

/**
 * "Don't buy" (declined: true) or undo (false) on a check. Only the user
 * decides: the web app (same origin) is allowed; any other client, the
 * Guardrail extension included, needs the owner token.
 */
export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true, extension: true });
    // Web app only: the app passes; anything else, the extension included, needs the owner token.
    await assertOwner(request, kind);
    const parsed = DeclineSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    const entry = await markDeclined(parsed.data.id, parsed.data.declined);
    return Response.json({ entry });
  } catch (err) {
    return errorResponse(err);
  }
}
