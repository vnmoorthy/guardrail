import { assertLocalHost, assertOwner, assertTrustedRequest, requireJson } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { clearLog, readLog } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Newest first. */
export async function GET(request: Request) {
  try {
    assertLocalHost(request);
    const log = await readLog();
    return Response.json({ entries: log.reverse() });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const kind = assertTrustedRequest(request);
    if (kind !== "same-origin") requireJson(request);
    await assertOwner(request, kind);
    await clearLog();
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
