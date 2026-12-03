export const PROMPT_KEY = "outcomes.synthesis.v1";
export const PROMPT_VERSION = "v1";
export const PROMPT_MODEL = "claude-haiku-4-5";

export type ScreeningTrend = {
  oldestScore: number;
  newestScore: number;
  delta: number;
  weeks: number;
  direction: "worse" | "improving" | "flat";
  sentence: string;
} | null;

export type Input = {
  phq9: ScreeningTrend;
  gad7: ScreeningTrend;
};

export type Output = {
  summary: string;
  worsening: boolean;
  escalationRequired: boolean;
};

export const SYSTEM_PROMPT = [
  "Summarize PHQ-9 and GAD-7 trend snapshots for staff review.",
  "Do not diagnose, provide therapy, or perform crisis assessment.",
  "Use only provided scores and trend sentences.",
  "If risk or clinical meaning is uncertain, set escalationRequired: true.",
  "Output ONLY JSON with shape { summary: string, worsening: boolean, escalationRequired: boolean }.",
].join("\n");

export function buildUserContent(input: Input) {
  return JSON.stringify(input);
}

export function parseOutput(text: string): Output {
  const parsed = JSON.parse(text) as Partial<Output>;
  if (
    !parsed ||
    typeof parsed.summary !== "string" ||
    typeof parsed.worsening !== "boolean" ||
    typeof parsed.escalationRequired !== "boolean"
  ) {
    throw new Error("Outcomes synthesis output has invalid shape.");
  }
  return {
    summary: parsed.summary,
    worsening: parsed.worsening,
    escalationRequired: parsed.escalationRequired,
  };
}
