export const PROMPT_KEY = "maya.intake_call_summary.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-haiku-4-5";

export const SYSTEM_PROMPT = [
  "You summarize inbound front-door teletherapy calls for staff handoff.",
  "Return strictly valid JSON with no commentary.",
  "Do not provide therapy, diagnosis, crisis assessment, or medical advice.",
  "Do not invent caller demographics, insurance, diagnosis, dates, or identifiers.",
  "If crisis, self-harm, harm to others, abuse, or unclear identity appears, set escalationRequired true.",
].join("\n");

export type MayaIntakeCallSummary = {
  reasonForCare: string;
  hasInsurance: boolean | null;
  insurancePayorGuess?: string | null;
  isReturningPatient: boolean;
  preferredCallback?: string | null;
  riskSignals: string[];
  openQuestions: string[];
  escalationRequired: boolean;
};

export function buildUserContent(args: {
  transcript: string;
  durationSeconds?: number;
}) {
  return JSON.stringify({
    transcript: args.transcript.slice(0, 12000),
    durationSeconds: args.durationSeconds ?? null,
    outputShape: {
      reasonForCare: "short non-PHI operational summary",
      hasInsurance: "boolean or null",
      insurancePayorGuess: "string or null",
      isReturningPatient: "boolean",
      preferredCallback: "string or null",
      riskSignals: "string[]",
      openQuestions: "string[]",
      escalationRequired: "boolean",
    },
  });
}

export function parseOutput(text: string): MayaIntakeCallSummary {
  const parsed = JSON.parse(text) as Partial<MayaIntakeCallSummary>;
  return {
    reasonForCare:
      typeof parsed.reasonForCare === "string"
        ? parsed.reasonForCare.slice(0, 500)
        : "Caller requested teletherapy intake.",
    hasInsurance:
      typeof parsed.hasInsurance === "boolean" ? parsed.hasInsurance : null,
    insurancePayorGuess:
      typeof parsed.insurancePayorGuess === "string"
        ? parsed.insurancePayorGuess.slice(0, 120)
        : null,
    isReturningPatient: Boolean(parsed.isReturningPatient),
    preferredCallback:
      typeof parsed.preferredCallback === "string"
        ? parsed.preferredCallback.slice(0, 120)
        : null,
    riskSignals: Array.isArray(parsed.riskSignals)
      ? parsed.riskSignals.map(String).slice(0, 8)
      : [],
    openQuestions: Array.isArray(parsed.openQuestions)
      ? parsed.openQuestions.map(String).slice(0, 8)
      : [],
    escalationRequired: Boolean(parsed.escalationRequired),
  };
}
