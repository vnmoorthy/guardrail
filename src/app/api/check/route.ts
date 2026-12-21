import { assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { runCheck } from "@/lib/check";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { CheckRequestSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertTrustedRequest(request, { json: true, extension: true });
    const body = await readJson(request);
    if (body && typeof body === "object" && "rules" in body) {
      throw new GuardrailError(
        "bad_input",
        "Rules can't be changed per check. Edit them on the Rules page (PUT /api/rules)."
      );
    }
    const parsed = CheckRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    }
    return Response.json(await runCheck(parsed.data));
  } catch (err) {
    return errorResponse(err);
  }
}
