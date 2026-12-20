import { describeIssues, readJson } from "@/lib/api";
import { runCheck } from "@/lib/check";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { CheckRequestSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const parsed = CheckRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    }
    return Response.json(await runCheck(parsed.data));
  } catch (err) {
    return errorResponse(err);
  }
}
