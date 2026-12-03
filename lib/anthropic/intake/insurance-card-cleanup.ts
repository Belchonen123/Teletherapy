export const PROMPT_KEY = "iris.insurance_card_cleanup.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-haiku-4-5";

export const SYSTEM_PROMPT = [
  "Clean OCR text from insurance cards into structured candidate fields.",
  "Never invent member IDs, group numbers, payor names, or plan names.",
  "Return JSON: { payor, planName, memberId, groupNumber, confidence }.",
  "Use null for unknown fields and confidence below 0.7 when OCR is ambiguous.",
].join("\n");
