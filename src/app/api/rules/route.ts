import { assertLocalHost, assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { isStricterOrEqual } from "@/lib/rules-engine";
import { loadDefaultRules, loadRules, saveRules } from "@/lib/store";
import type { Rules } from "@/lib/types";
import { RulesSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    assertLocalHost(request);
    return Response.json({ rules: await loadRules(), defaults: await loadDefaultRules() });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Replace the full rule set (validated). */
export async function PUT(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true });
    const parsed = RulesSchema.strict().safeParse(await readJson(request));
    if (!parsed.success) {
      throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    }
    // Tightening is always fine; loosening from outside the app needs the owner token.
    if (kind !== "same-origin" && !onlyTightens(await loadRules(), parsed.data)) {
      await assertOwner(request, kind);
    }
    return Response.json({ rules: await saveRules(parsed.data) });
  } catch (err) {
    return errorResponse(err);
  }
}

function onlyTightens(before: Rules, after: Rules): boolean {
  return (Object.keys(after) as (keyof Rules)[]).every((k) => isStricterOrEqual(k, before[k], after[k]));
}
