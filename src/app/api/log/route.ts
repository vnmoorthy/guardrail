import { assertLocalHost, assertTrustedRequest } from "@/lib/api";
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
    assertTrustedRequest(request);
    await clearLog();
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
