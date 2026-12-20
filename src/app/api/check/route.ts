import { runCheck } from "@/lib/check";
import { CheckRequestSchema } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = CheckRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request.", detail: parsed.error.issues },
      { status: 400 }
    );
  }
  try {
    const result = await runCheck(parsed.data);
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const missingKey = message.includes("FIREWORKS_API_KEY");
    return Response.json(
      { error: missingKey ? "FIREWORKS_API_KEY is not configured on the server." : message },
      { status: missingKey ? 503 : 502 }
    );
  }
}
