import {
  ExtractionSchema,
  type Extraction,
} from "./types";

const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
export const FIREWORKS_MODEL =
  process.env.FIREWORKS_MODEL ?? "glm-5p3-flash-ultrafast";

const SYSTEM_PROMPT = `You extract the real commercial terms from purchase, pricing and checkout pages.

Rules:
- Use ONLY the page text provided. Never invent or guess numbers.
- Every non-null field MUST include a short verbatim quote copied from the page as evidence. If you cannot find a value, set value to null and quote to null.
- Prices are numbers in USD. If a page shows a range, use the cheapest the user could actually pay at checkout.
- trial_converts_on_or_after: a short description like "7-day free trial, then $9.99/month after trial ends".
- trial_days: the trial length in days if stated, else null.
- commitment_months: minimum commitment. A monthly plan you can cancel anytime = 1. "Annual plan, billed monthly" or "12-month commitment" = 12. Prepaid annual = 12.
- early_termination_fee: any fee for cancelling early — a number if stated ("$59.99") or the text if partial ("50% of remaining dues"). null if none.
- cancel_method: how you cancel. "self_serve" if there is an account/settings button or "cancel online", "phone" if phone-only, etc.
- pre_ticked_addons: add-ons that are selected by default at checkout (look for "selected", default-checked bundles, "includes X").
- added_fees: mandatory extra charges on top of the headline price (activation, service, regulatory, taxes excluded, shipping if required, resort fees, "plus $X/mo equipment").
- auto_renew: true if the plan renews automatically (default for subscriptions and trials).
- other_catches: anything else a careful buyer would want flagged (limited-time pricing, price increases after year 1, credits that expire, waitlist).

Respond with a single JSON object and nothing else. No markdown fences.`;

function stripFences(s: string): string {
  return s
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

async function callOnce(pageText: string, intent?: string): Promise<Extraction> {
  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    throw new Error(
      "FIREWORKS_API_KEY is not set. Add it to guardrail/.env.local and restart."
    );
  }
  const userContent = intent
    ? `The user's intent: ${intent}\n\nPage text:\n${pageText}`
    : `Page text:\n${pageText}`;

  const res = await fetch(FIREWORKS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: FIREWORKS_MODEL,
      temperature: 0,
      max_tokens: 1400,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Fireworks API error ${res.status}: ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error("Fireworks returned no content");
  const parsed = ExtractionSchema.safeParse(JSON.parse(stripFences(content)));
  if (!parsed.success) {
    throw new Error(
      `Extraction failed schema validation: ${parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return parsed.data;
}

/** Extract structured terms with one retry (LLM output occasionally drifts). */
export async function extractTerms(
  pageText: string,
  intent?: string
): Promise<Extraction> {
  try {
    return await callOnce(pageText, intent);
  } catch (err) {
    if (err instanceof Error && err.message.includes("FIREWORKS_API_KEY")) {
      throw err;
    }
    try {
      return await callOnce(pageText, intent);
    } catch (err2) {
      if (err2 instanceof Error && err2.message.includes("FIREWORKS_API_KEY")) {
        throw err2;
      }
      throw new Error(
        `Term extraction failed: ${err2 instanceof Error ? err2.message : err2}`
      );
    }
  }
}
