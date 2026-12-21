import { assertLocalHost, assertOwner, assertTrustedRequest, requireJson } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { confirmedThisMonth } from "@/lib/controls";
import { clearLog, readLog } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Newest first, with this month's confirmed-purchase total. */
export async function GET(request: Request) {
  try {
    assertLocalHost(request);
    const log = await readLog();
    // "Confirmed this month": what the user marked "I bought this", in this computer's local month.
    return Response.json({ month: confirmedThisMonth(log), entries: log.reverse() });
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
