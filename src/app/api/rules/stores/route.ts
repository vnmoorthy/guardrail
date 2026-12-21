import { z } from "zod";
import { assertOwner, assertTrustedRequest, describeIssues, readJson } from "@/lib/api";
import { normaliseStore, withStore } from "@/lib/controls";
import { GuardrailError, errorResponse } from "@/lib/errors";
import { mutateRules } from "@/lib/store";

export const dynamic = "force-dynamic";

const StoreChangeSchema = z
  .object({
    list: z.enum(["blocked", "trusted"]),
    action: z.enum(["add", "remove"]),
    store: z.string().trim().min(1, "store is required").max(2048),
  })
  .strict();

/**
 * Add a store to, or remove one from, the blocked or trusted list. Blocking
 * a store or un-trusting one tightens the rules, so any local client may do
 * it; the reverse loosens them and needs the owner (the app, or the token).
 */
export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request, { json: true });
    const parsed = StoreChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new GuardrailError("bad_input", describeIssues(parsed.error.issues));
    const { list, action } = parsed.data;
    const store = normaliseStore(parsed.data.store);
    const tightens = (list === "blocked") === (action === "add");
    if (!tightens) await assertOwner(request, kind);
    const rules = await mutateRules((r) =>
      withStore(r, list === "blocked" ? "blocked_stores" : "trusted_stores", store, action === "add")
    );
    return Response.json({ rules, store });
  } catch (err) {
    return errorResponse(err);
  }
}
