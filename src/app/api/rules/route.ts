import { assertLocalHost, assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { normaliseStore } from "@/lib/controls";
import { loadDefaultRules, loadRules, mutateRules, onlyTightens } from "@/lib/store";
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
    const body = parsed.data;
    // Spending controls left out of the body keep their saved values, so a
    // client that only knows the original six rules can't wipe store lists
    // or lift the agent pause by accident.
    const merge = (current: typeof body) => ({
      ...current,
      ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)),
      ...(body.blocked_stores ? { blocked_stores: dedupe(body.blocked_stores) } : {}),
      ...(body.trusted_stores ? { trusted_stores: dedupe(body.trusted_stores) } : {}),
    });
    // Tightening is always fine; loosening from outside the app needs the owner token.
    const current = await loadRules();
    if (kind !== "same-origin" && !onlyTightens(current, merge(current))) {
      await assertOwner(request, kind);
    }
    return Response.json({ rules: await mutateRules(merge) });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Store domains normalised to registrable domains, without repeats. */
function dedupe(stores: string[]): string[] {
  return [...new Set(stores.map(normaliseStore))].sort();
}
