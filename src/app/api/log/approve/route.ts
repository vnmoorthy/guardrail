import { z } from "zod";
import { assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { approveOverride } from "@/lib/store";
import { CheckSource } from "@/lib/types";

export const dynamic = "force-dynamic";

const ApproveSchema = z.object({
  id: z.string().min(1, "id of the check is required"),
  source: CheckSource.optional(),
});

/** Record "approve anyway": the user goes ahead despite ASK/BLOCK. */
export async function POST(request: Request) {
  try {
    // The Guardrail extension's own "Approve anyway" button stays allowed;
    // other non-browser clients (an agent with a shell) need the owner token.
    const kind = assertTrustedRequest(request, { json: true, extension: true });
    if (kind !== "extension") await assertOwner(request, kind);
    const parsed = ApproveSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    }
    const entry = await approveOverride(parsed.data.id, parsed.data.source ?? "web");
    return Response.json({ entry });
  } catch (err) {
    return errorResponse(err);
  }
}
