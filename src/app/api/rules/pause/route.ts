import { z } from "zod";
import { assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { mutateRules } from "@/lib/store";

export const dynamic = "force-dynamic";

const PauseSchema = z.object({ paused: z.boolean() }).strict();

/** Pause (anyone local) or resume (owner only) agent purchases. */
export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true });
    const parsed = PauseSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    if (!parsed.data.paused) await assertOwner(request, kind);
    const rules = await mutateRules((r) => ({ ...r, agent_purchases_paused: parsed.data.paused }));
    return Response.json({ rules });
  } catch (err) {
    return errorResponse(err);
  }
}
