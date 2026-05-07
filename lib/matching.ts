import crypto from "crypto";

import type { Id } from "@/convex/_generated/dataModel";

export type HardConstraints = {
  stateOfResidence?: string;
  insurance?: string;
  acceptingNewPatientsOnly: boolean;
};

export type PatientMatchInput = {
  name?: string;
  stateOfResidence?: string;
  symptoms: string[];
  specialtyInterests: string[];
  preferredLanguages: string[];
  therapistGenderPreference?: string;
  whatBringsYouHere?: string;
  clinicalSummary?: string;
  availabilityPreference?: string;
  insurance?: string;
};

export type TherapistCandidate = {
  therapistId: Id<"therapists">;
  displayName: string;
  shortBio?: string;
  bio?: string;
  treatmentApproach?: string;
  credentials?: string;
  specialties: string[];
  modalities: string[];
  languages: string[];
  acceptedInsurance: string[];
  licenseStates: string[];
  availabilityMode?: string;
  acceptingNewPatients: boolean;
};

export type MatchResult = {
  therapistId: Id<"therapists">;
  score: number;
  explanation: string;
};

export function normalizeInsurance(value?: string) {
  if (!value) return undefined;
  const text = value.trim().toLowerCase();
  if (!text) return undefined;
  if (text.includes("medicaid")) return "Medicaid";
  if (text.includes("molina")) return "Molina";
  if (text.includes("uhc") || text.includes("unitedhealth"))
    return "UnitedHealthcare";
  if (text.includes("aetna")) return "Aetna";
  if (text.includes("cigna")) return "Cigna";
  if (text.includes("blue") || text.includes("bcbs")) return "Blue Cross";
  return value.trim();
}

export function normalizeState(value?: string) {
  const upper = (value ?? "").trim().toUpperCase();
  return upper.length === 2 ? upper : undefined;
}

export function hardFilterTherapists(args: {
  therapists: TherapistCandidate[];
  hard: HardConstraints;
}) {
  const state = normalizeState(args.hard.stateOfResidence);
  const insurance = normalizeInsurance(args.hard.insurance);
  const acceptingOnly = args.hard.acceptingNewPatientsOnly;

  return args.therapists.filter((t) => {
    if (acceptingOnly && !t.acceptingNewPatients) return false;
    if (state && !t.licenseStates.map((s) => s.toUpperCase()).includes(state))
      return false;
    if (insurance) {
      const accepted = t.acceptedInsurance
        .map((v) => normalizeInsurance(v))
        .filter(Boolean) as string[];
      if (!accepted.includes(insurance)) return false;
    }
    return true;
  });
}

export function stableHash(value: unknown) {
  const normalizeForHash = (input: unknown): unknown => {
    if (Array.isArray(input)) {
      return input.map(normalizeForHash);
    }

    if (typeof input === "object" && input !== null) {
      const record = input as Record<string, unknown>;
      return Object.keys(record)
        .sort()
        .reduce<Record<string, unknown>>((normalized, key) => {
          normalized[key] = normalizeForHash(record[key]);
          return normalized;
        }, {});
    }

    return input;
  };

  const json = JSON.stringify(normalizeForHash(value));
  return crypto.createHash("sha256").update(json).digest("hex");
}

export function heuristicRank(args: {
  patient: PatientMatchInput;
  therapists: TherapistCandidate[];
}) {
  const symptoms = new Set(args.patient.symptoms.map((s) => s.toLowerCase()));
  const interests = new Set(
    args.patient.specialtyInterests.map((s) => s.toLowerCase()),
  );
  const preferredLanguages = new Set(
    args.patient.preferredLanguages.map((s) => s.toLowerCase()),
  );

  const scored = args.therapists.map((t) => {
    const specialties = t.specialties.map((s) => s.toLowerCase());
    const languages = t.languages.map((s) => s.toLowerCase());
    let score = 40;

    for (const s of specialties) {
      if (interests.has(s)) score += 18;
      for (const sym of symptoms) {
        if (s.includes(sym) || sym.includes(s)) score += 8;
      }
    }

    for (const lang of languages) {
      if (preferredLanguages.has(lang)) score += 10;
    }

    if (t.availabilityMode && args.patient.availabilityPreference) {
      if (
        t.availabilityMode
          .toLowerCase()
          .includes(args.patient.availabilityPreference.toLowerCase())
      ) {
        score += 6;
      }
    }

    score = Math.max(0, Math.min(100, score));
    const topSpecialty = t.specialties[0] ?? "therapy";
    const explanation = `${t.displayName} has experience in ${topSpecialty} and matches key preferences like language and availability when possible.`;

    return { therapistId: t.therapistId, score, explanation };
  });

  return scored.sort((a, b) => b.score - a.score);
}
