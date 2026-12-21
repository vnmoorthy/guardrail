import { z } from "zod";
import { assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { markPurchased } from "@/lib/store";

export const dynamic = "force-dynamic";

const PurchaseSchema = z
  .object({
    id: z.string().min(1, "id of the check is required").max(100),
    bought: z.boolean(),
  })
  .strict();

/**
 * "I bought this" (bought: true) or undo (false) on a check. Only the user
 * may say what they bought: the web app and the Guardrail extension; any
 * other client (an agent with a shell) needs the owner token.
 */
export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true, extension: true });
    if (kind !== "extension") await assertOwner(request, kind);
    const parsed = PurchaseSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    const entry = await markPurchased(parsed.data.id, parsed.data.bought);
    return Response.json({ entry });
  } catch (err) {
    return errorResponse(err);
  }
}
