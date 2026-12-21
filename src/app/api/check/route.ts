import { assertTrustedRequest, describeIssues, hasOwnerToken, readJson } from "@/lib/api";
import { runCheck } from "@/lib/check";
import { precheck } from "@/lib/controls";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { CheckRequestSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true, extension: true });
    // A non-browser client (no Origin, no Sec-Fetch-Site: curl, scripts, an
    // agent with a shell) counts as an agent for the pause, whatever `source`
    // it claims, unless it sends the owner token.
    const agent = kind === "non-browser" && !(await hasOwnerToken(request));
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
    // Blocked stores stop here, before the page is fetched or the model called.
    return Response.json((await precheck(parsed.data, { agent })) ?? (await runCheck(parsed.data)));
  } catch (err) {
    return errorResponse(err);
  }
}
