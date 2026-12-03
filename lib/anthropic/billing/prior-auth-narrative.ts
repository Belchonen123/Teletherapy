export const PROMPT_KEY = "clara.prior_auth_narrative.v1";
export const PROMPT_VERSION = "v1_2026-05-07";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export type Input = {
  state: string;
  payerName: string;
  diagnoses: Array<{
    icd10: string;
    label: string | null;
    onsetDateIso: string | null;
  }>;
  goalTitles: string[];
  progress: Array<{
    type: string;
    score: number;
    severity: string;
    completedAt: number;
  }>;
};

export type Output = {
  medicalNecessity: string;
};

export const SYSTEM_PROMPT =
  "You draft prior authorization medical necessity narratives. Output ONLY valid JSON. Include only info provided. Do not add new diagnoses, medications, or events. Keep language clinical, concise, and payer-friendly.";

export function buildUserContent(input: Input) {
  return JSON.stringify({
    promptVersion: PROMPT_VERSION,
    instructions: {
      output: {
        shape: "{ medicalNecessity: string }",
        rules: [
          "Use the patient's diagnoses, treatment goals, and progress snapshot only.",
          "Do not include psychotherapy note details or verbatim session transcript content.",
          "Do not hallucinate: if info is missing, state it as 'not available in the provided record snapshot'.",
          "Mention state and payer requirements as generic framing, not as legal advice.",
        ],
      },
    },
    state: input.state,
    payerName: input.payerName,
    diagnoses: input.diagnoses,
    treatmentGoals: input.goalTitles,
    progressSnapshot: input.progress,
  });
}

export function parseOutput(text: string): Output {
  const parsed = JSON.parse(text) as Partial<Output>;
  if (!parsed || typeof parsed.medicalNecessity !== "string") {
    throw new Error("Prior auth narrative output missing medicalNecessity.");
  }
  return { medicalNecessity: parsed.medicalNecessity };
}
