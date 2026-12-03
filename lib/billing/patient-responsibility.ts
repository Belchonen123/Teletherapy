import type { Normalized835Line } from "./era-normalizer";

export type PatientResponsibilityResult = {
  patientResponsibilityCents: number;
  reason: "era_explicit" | "paid_less_than_allowed" | "none";
};

export function calculatePatientResponsibilityFromEraLine(
  line: Normalized835Line,
): PatientResponsibilityResult {
  if ((line.patientResponsibilityCents ?? 0) > 0) {
    return {
      patientResponsibilityCents: Math.max(
        0,
        Math.round(line.patientResponsibilityCents ?? 0),
      ),
      reason: "era_explicit",
    };
  }

  if (
    line.status === "partial" &&
    line.allowedCents !== undefined &&
    line.allowedCents > line.paidCents
  ) {
    return {
      patientResponsibilityCents: Math.max(
        0,
        Math.round(line.allowedCents - line.paidCents),
      ),
      reason: "paid_less_than_allowed",
    };
  }

  return { patientResponsibilityCents: 0, reason: "none" };
}
