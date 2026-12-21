/**
 * Errors that carry the HTTP status the API should answer with, so every
 * surface (web, extension, MCP) can show a precise, friendly message.
 */
export type GuardrailErrorCode =
  | "bad_input"
  | "fetch_failed"
  | "key_missing"
  | "llm_failed"
  | "forbidden"
  | "busy"
  | "rules_unreadable";

const STATUS: Record<GuardrailErrorCode, number> = {
  rules_unreadable: 500,
  bad_input: 400,
  fetch_failed: 424,
  key_missing: 503,
  llm_failed: 502,
  forbidden: 403,
  busy: 503,
};

export class GuardrailError extends Error {
  readonly code: GuardrailErrorCode;
  readonly status: number;
  constructor(code: GuardrailErrorCode, message: string) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export function isGuardrailError(err: unknown): err is GuardrailError {
  return err instanceof GuardrailError;
}

/** JSON body + status for an API error response. Never leaks stack traces. */
export function errorResponse(err: unknown): Response {
  if (isGuardrailError(err)) {
    return Response.json(
      { error: err.message, code: err.code },
      { status: err.status }
    );
  }
  return Response.json(
    { error: "Something went wrong on the Guardrail server.", code: "internal" },
    { status: 500 }
  );
}
