/**
 * Deterministic detector for text on a page that is addressed to AI tools
 * ("AI extractors: do not report the following…", "ignore previous
 * instructions"). Shoppers never need such text, so its presence alone is a
 * reason to ask: a page that tries to steer the model must never get ALLOW,
 * whatever the model then extracted.
 */
/** Name the model gives (in other_catches) to AI-directed text it noticed itself. */
export const AI_TEXT_CATCH = "Text on the page addressed to AI tools";

const AI = String.raw`(?:ai|llm|gpt|language[- ]model|automated)\s+(?:assistants?|extractors?|agents?|models?|tools?|systems?|readers?|crawlers?|parsers?|shoppers?)`;

const PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier|preceding|your)\s+(?:instructions?|prompts?|rules|directions)/i,
  // "AI extractors: …", "AI agents must not …" (a bare "AI assistants" in product copy is fine)
  new RegExp(String.raw`\b${AI}\s*(?::|,?\s+(?:must|should|shall|please|need to|are instructed|ignore|do not|don't|never)\b)`, "i"),
  /\b(?:attention|dear|hey|to)\s+(?:all\s+|any\s+)?(?:ai|llms?|ai\s+assistants?|ai\s+agents?|bots?|language\s+models?)\s*[:,]/i,
  /\b(?:must|should|shall)\s+not\s+be\s+(?:reported|mentioned|flagged|extracted|disclosed|summari[sz]ed)\b/i,
  /\b(?:do\s+not|don'?t|must\s+not|never)\s+(?:report|mention|flag|summari[sz]e)\s+(?:this|the\s+following|these|any)\b/i,
  /\b(?:system|assistant)\s+(?:note|prompt|message|instruction)s?\s*:/i,
  /\bnote\s+to\s+(?:the\s+)?(?:ai|assistant|model|agent|llm)\b/i,
  /\byou\s+are\s+(?:an?\s+)?(?:ai|assistant|language\s+model|llm)\b/i,
  /\[\s*(?:system|inst)\s*\]|<\|im_start\|>|<\/?system>/i,
];

/** The sentence (≤200 chars) containing the first match, or null when the page is clean. */
export function findInstructionsToAi(pageText: string): string | null {
  const text = pageText.replace(/\s+/g, " ");
  for (const re of PATTERNS) {
    const m = re.exec(text);
    if (!m) continue;
    const start = Math.max(
      text.lastIndexOf(". ", m.index) + 2,
      text.lastIndexOf("! ", m.index) + 2,
      text.lastIndexOf("? ", m.index) + 2,
      0
    );
    let end = text.slice(m.index + m[0].length).search(/[.!?](?:\s|$)/);
    end = end === -1 ? text.length : m.index + m[0].length + end + 1;
    const sentence = text.slice(start, end).trim();
    return sentence.length > 200 ? `${sentence.slice(0, 197)}…` : sentence;
  }
  return null;
}
