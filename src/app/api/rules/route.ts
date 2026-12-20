import { describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { DEFAULT_RULES, loadRules, saveRules } from "@/lib/store";
import { RulesSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ rules: await loadRules(), defaults: DEFAULT_RULES });
}

/** Replace the full rule set (validated). */
export async function PUT(request: Request) {
  try {
    const parsed = RulesSchema.strict().safeParse(await readJson(request));
    if (!parsed.success) {
      throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    }
    return Response.json({ rules: await saveRules(parsed.data) });
  } catch (err) {
    return errorResponse(err);
  }
}
