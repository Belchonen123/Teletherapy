export const claimSourceFieldMap = {
  clinicalNote: [
    "notes.status",
    "notes.sessionId",
    "notes.currentVersionId",
    "noteVersions.fieldsJson",
  ],
  encounter: [
    "sessions.appointmentId",
    "sessions.startedAt",
    "sessions.endedAt",
    "appointments.visitType",
    "appointments.modality",
    "appointments.startsAt",
    "appointments.endsAt",
  ],
  coding: [
    "billingCodeSelections.cpt",
    "billingCodeSelections.modifier95",
    "billingCodeSelections.pos",
    "patientDiagnoses.icd10Code",
  ],
  coverage: [
    "patientInsurance.coverageStatus",
    "appointments.authorizationId",
    "appointments.authorizationNumber",
    "authorizations.payerName",
  ],
  financial: [
    "feeSchedule.rateCents",
    "charges.expectedReimbursementCents",
    "charges.patientOwesCents",
    "charges.patientPaidCents",
    "charges.patientWriteOffCents",
  ],
} as const;

export function sourceFieldSummary() {
  return Object.entries(claimSourceFieldMap).map(([section, fields]) => ({
    section,
    fields: [...fields],
  }));
}
