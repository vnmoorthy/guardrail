import { errorResponse } from "@/lib/errors";
import { resetRules } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    return Response.json({ rules: await resetRules() });
  } catch (err) {
    return errorResponse(err);
  }
}
