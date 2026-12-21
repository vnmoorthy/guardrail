import { assertOwner, assertTrustedRequest, requireJson } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { resetRules } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const kind = assertTrustedRequest(request);
    // The app's own page is trusted as is; every other client must send JSON
    // (no preflight-free "simple" requests) and the owner token.
    if (kind !== "same-origin") requireJson(request);
    await assertOwner(request, kind);
    return Response.json({ rules: await resetRules() });
  } catch (err) {
    return errorResponse(err);
  }
}
