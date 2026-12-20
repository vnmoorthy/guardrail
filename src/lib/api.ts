import { GuardrailError } from "./errors";

/** Parse a JSON request body, turning malformed JSON into a 400. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new GuardrailError("bad_input", "The request body must be valid JSON.");
  }
}

/** First zod issue as a readable sentence, e.g. "monthly_budget_usd: must be positive". */
export function describeIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
): string {
  const i = issues[0];
  if (!i) return "Invalid request.";
  const where = i.path.map(String).join(".");
  return where ? `${where}: ${i.message}` : i.message;
}
