import { decryptField } from "@/lib/field-encryption";

export type MandatoryReportType =
  | "child_abuse"
  | "elder_abuse"
  | "duty_to_warn";

export type MandatoryReportForm = {
  // Required for all states (baseline template).
  incidentDateIso?: string;
  incidentLocation?: string;
  basis: string; // narrative basis for report
  actionsTaken?: string;
  involvedParties?: string;
  // Duty-to-warn / Tarasoff specific
  threatenedPerson?: string;
  threatDetails?: string;
  // Reporter
  reporterName?: string;
  reporterPhone?: string;
  reporterFacility?: string;
};

export function normalizeState(state: string | null | undefined) {
  const s = (state ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(s)) return s;
  return "NA";
}

export function patientStateFromEncrypted(encryptedState: string | undefined) {
  return normalizeState(decryptField(encryptedState) ?? "");
}

export function defaultFormForType(
  type: MandatoryReportType,
): MandatoryReportForm {
  if (type === "duty_to_warn") {
    return {
      basis: "",
      threatenedPerson: "",
      threatDetails: "",
      actionsTaken: "",
      incidentDateIso: "",
      incidentLocation: "",
    };
  }
  return {
    basis: "",
    incidentDateIso: "",
    incidentLocation: "",
    actionsTaken: "",
    involvedParties: "",
  };
}

export function stateReportingTemplate(
  state: string,
  type: MandatoryReportType,
) {
  // NOTE: This is a placeholder mapping. Requirements differ per state and agency.
  // We store per-state template metadata here so the form can evolve without schema churn.
  const base = {
    state,
    type,
    requiredFields: ["basis"] as Array<keyof MandatoryReportForm>,
    recipientHint: "Use your state’s designated reporting agency contact info.",
  };

  if (state === "CA" && type === "child_abuse") {
    return {
      ...base,
      requiredFields: ["basis", "incidentDateIso", "incidentLocation"],
      recipientHint:
        "California: contact local child protective services or law enforcement per policy.",
    };
  }

  if (state === "NY" && type === "elder_abuse") {
    return {
      ...base,
      requiredFields: ["basis", "incidentDateIso"],
      recipientHint:
        "New York: confirm local APS reporting requirements per county.",
    };
  }

  return base;
}
