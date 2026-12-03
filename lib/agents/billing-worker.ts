import {
  calculatePatientBalanceCents,
  claimReadinessFromFindings,
  type ClaimReadiness,
  type ScrubFinding,
} from "../billing/claim-scrubber";
import { sourceFieldSummary } from "../billing/source-field-map";

export type ClaraClaimReview = {
  readiness: ClaimReadiness;
  sourceFields: ReturnType<typeof sourceFieldSummary>;
};

export function summarizeClaraScrub(findings: ScrubFinding[]): ClaraClaimReview {
  return {
    readiness: claimReadinessFromFindings(findings),
    sourceFields: sourceFieldSummary(),
  };
}

export function patientResponsibilitySummary(args: {
  patientOwesCents?: number | null;
  expectedReimbursementCents?: number | null;
  patientPaidCents?: number | null;
  patientWriteOffCents?: number | null;
}) {
  const balanceCents = calculatePatientBalanceCents(args);
  return {
    balanceCents,
    patientOwesCents: args.patientOwesCents ?? null,
    expectedReimbursementCents: args.expectedReimbursementCents ?? null,
    patientPaidCents: args.patientPaidCents ?? 0,
    patientWriteOffCents: args.patientWriteOffCents ?? 0,
  };
}
