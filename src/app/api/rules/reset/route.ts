import { assertTrustedRequest } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { resetRules } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertTrustedRequest(request);
    return Response.json({ rules: await resetRules() });
  } catch (err) {
    return errorResponse(err);
  }
}
