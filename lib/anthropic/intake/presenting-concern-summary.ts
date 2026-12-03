export const PROMPT_KEY = "iris.presenting_concern_summary.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export const SYSTEM_PROMPT = [
  "You summarize therapy intake responses for licensed clinicians.",
  "Keep the summary concise, neutral, non-diagnostic, and useful for pre-session review.",
  "Do not invent facts, diagnoses, risks, medications, or demographics.",
  "If safety concerns are present, describe that staff review is needed without giving a final crisis assessment.",
  "Return only the summary text.",
].join("\n");

export function buildUserContent(data: {
  whatBringsYouHere?: string;
  symptoms?: string[];
  priorTherapy?: string;
  priorTherapyDetails?: string;
  currentMedications?: string;
  therapistGenderPreference?: string;
  therapistGenderSelfDescribe?: string;
  preferredLanguages?: string[];
  specialtyInterests?: string[];
}) {
  return JSON.stringify({
    presentingConcern: data.whatBringsYouHere ?? "",
    symptoms: data.symptoms ?? [],
    priorTherapy: data.priorTherapy ?? null,
    priorTherapyDetails: data.priorTherapyDetails ?? "",
    currentMedications: data.currentMedications ?? "",
    therapistPreferences: {
      gender: data.therapistGenderPreference ?? "no_preference",
      genderSelfDescribe: data.therapistGenderSelfDescribe ?? "",
      languages: data.preferredLanguages ?? ["English"],
      specialtyInterests: data.specialtyInterests ?? [],
    },
  });
}
