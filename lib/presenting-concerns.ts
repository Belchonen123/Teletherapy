import { z } from "zod";

export const symptomOptions = [
  "sleep",
  "appetite",
  "mood",
  "anxiety",
  "panic",
  "trauma",
  "relationships",
  "grief",
] as const;

export const therapistGenderOptions = [
  "no_preference",
  "woman",
  "man",
  "nonbinary",
  "self_describe",
] as const;

export const languageOptions = [
  "English",
  "Spanish",
  "Arabic",
  "French",
  "Mandarin",
  "Portuguese",
  "Vietnamese",
  "ASL",
] as const;

export const specialtyInterestOptions = [
  "anxiety",
  "depression",
  "trauma",
  "grief",
  "relationships",
  "panic",
  "life_transitions",
  "identity",
] as const;

const phoneRegex =
  /^(\+1[\s.-]?)?(\([2-9]\d{2}\)|[2-9]\d{2})[\s.-]?[2-9]\d{2}[\s.-]?\d{4}$/;

export const presentingConcernsSchema = z.object({
  whatBringsYouHere: z.string().trim().max(4000).optional().or(z.literal("")),
  symptoms: z.array(z.enum(symptomOptions)).max(symptomOptions.length),
  priorTherapy: z
    .enum(["yes", "no", "not_sure", "prefer_not_to_say"])
    .optional(),
  priorTherapyDetails: z.string().trim().max(2000).optional().or(z.literal("")),
  currentMedications: z.string().trim().max(2000).optional().or(z.literal("")),
  emergencyContactName: z
    .string()
    .trim()
    .min(1, "Emergency contact name is required.")
    .max(120),
  emergencyContactPhone: z
    .string()
    .trim()
    .regex(phoneRegex, "Enter a valid US phone number."),
  emergencyContactRelationship: z
    .string()
    .trim()
    .min(1, "Relationship is required.")
    .max(80),
  therapistGenderPreference: z.enum(therapistGenderOptions),
  therapistGenderSelfDescribe: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal("")),
  preferredLanguages: z
    .array(z.enum(languageOptions))
    .max(languageOptions.length),
  specialtyInterests: z
    .array(z.enum(specialtyInterestOptions))
    .max(specialtyInterestOptions.length),
});

export const presentingConcernsSaveSchema = z.object({
  data: presentingConcernsSchema.partial(),
  step: z.number().int().min(0).max(5),
  completed: z.boolean(),
  savedForLater: z.boolean(),
  durationMs: z
    .number()
    .int()
    .min(0)
    .max(2 * 60 * 60 * 1000)
    .optional(),
});

export type PresentingConcernsDraft = z.infer<typeof presentingConcernsSchema>;

export function emptyPresentingConcerns(): PresentingConcernsDraft {
  return {
    whatBringsYouHere: "",
    symptoms: [],
    priorTherapy: undefined,
    priorTherapyDetails: "",
    currentMedications: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    emergencyContactRelationship: "",
    therapistGenderPreference: "no_preference",
    therapistGenderSelfDescribe: "",
    preferredLanguages: ["English"],
    specialtyInterests: [],
  };
}

export function buildFallbackClinicalSummary(data: PresentingConcernsDraft) {
  const concerns = data.whatBringsYouHere?.trim()
    ? data.whatBringsYouHere.trim()
    : "Patient did not provide a free-text presenting concern.";
  const symptoms = data.symptoms.length
    ? data.symptoms.join(", ")
    : "no symptom checkboxes selected";
  const therapyHistory = data.priorTherapy
    ? data.priorTherapy.replaceAll("_", " ")
    : "not specified";
  const medications = data.currentMedications?.trim()
    ? "Current medications were provided for clinician review."
    : "No current medications listed.";
  const matching = [
    `Therapist gender preference: ${data.therapistGenderPreference.replaceAll("_", " ")}`,
    `Languages: ${data.preferredLanguages.join(", ") || "not specified"}`,
    `Specialty interests: ${data.specialtyInterests.join(", ") || "not specified"}`,
  ].join("; ");

  return [
    `Presenting concern: ${concerns}`,
    `Symptoms selected: ${symptoms}.`,
    `Prior therapy: ${therapyHistory}. ${medications}`,
    `Matching preferences: ${matching}.`,
    "Emergency contact information is saved in the intake response for safety planning.",
  ].join("\n");
}
