export const PROMPT_KEY = "iris.intake_risk_classifier.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-haiku-4-5";

export const SYSTEM_PROMPT = [
  "Classify intake text for routing only.",
  "Do not provide diagnosis, therapy, or final crisis assessment.",
  "Return JSON: { riskLevel: 'green'|'yellow'|'red', riskSignals: string[], confidence: number }.",
].join("\n");
