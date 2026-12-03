export const PROMPT_KEY = "marketing.review_response.v1";
export const PROMPT_VERSION = "v1";
export const PROMPT_MODEL = "claude-haiku-4-5";

export type Tone = "calm_professional" | "warm_apologetic" | "brief_neutral";

export type Input = {
  tone: Tone;
  stars: number;
  reviewerName?: string;
  comment?: string;
};

export type Output = {
  draftText: string;
};

export const SYSTEM_PROMPT = [
  "Draft a HIPAA-safe public Google review response for a teletherapy clinic.",
  "Never confirm someone is a patient.",
  "Never reference PHI, diagnoses, treatment, scheduling details, billing details, or visit history.",
  "For negative or mixed reviews, acknowledge feedback and redirect to a private office channel.",
  "For positive reviews, thank the reviewer without implying a care relationship.",
  "Output ONLY JSON with shape { draftText: string }.",
].join("\n");

export function buildUserContent(input: Input) {
  return JSON.stringify({
    tone: input.tone,
    stars: input.stars,
    reviewerName: input.reviewerName,
    comment: input.comment,
  });
}

export function parseOutput(text: string): Output {
  const parsed = JSON.parse(text) as Partial<Output>;
  if (!parsed || typeof parsed.draftText !== "string") {
    throw new Error("Review response output missing draftText.");
  }
  return { draftText: parsed.draftText };
}
