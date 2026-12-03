export type ScrubFinding = {
  severity: "blocker" | "warning";
  code: string;
  message: string;
  chargeId?: string;
  suggestedFix?: string;
};

export type ScrubRepairSafety = "safe_deterministic" | "human_review";

const SAFE_DETERMINISTIC_CODES = new Set([
  "STALE_ELIGIBILITY",
  "MISSING_PROVIDER_TAXONOMY",
  "MISSING_PAYER_ID_UNAMBIGUOUS",
  "MISSING_MOD_95",
  "BAD_POS_TELEHEALTH",
  "CORRECTED_CLAIM_FREQUENCY",
]);

const HUMAN_REVIEW_CODES = new Set([
  "MISSING_CPT",
  "MISSING_ICD10",
  "MISSING_DIAGNOSIS_POINTER",
  "MISSING_AUTH",
  "AUTH_UNCERTAIN",
  "DUPLICATE_CLAIM_RISK",
  "SUBSCRIBER_AMBIGUITY",
  "PATIENT_IDENTITY_MISMATCH",
  "MEDICAL_NECESSITY",
  "WRITE_OFF",
  "REFUND",
  "PAYMENT_PLAN",
]);

export function scrubFailureReasons(findings: ScrubFinding[]) {
  return findings.map((finding) =>
    `${finding.severity}:${finding.code}:${finding.message}`,
  );
}

export function repairSafetyForFinding(
  finding: ScrubFinding,
): ScrubRepairSafety {
  if (HUMAN_REVIEW_CODES.has(finding.code)) return "human_review";
  if (SAFE_DETERMINISTIC_CODES.has(finding.code)) return "safe_deterministic";
  return finding.severity === "blocker" ? "human_review" : "safe_deterministic";
}

export function hasUnsafeRepairFinding(findings: ScrubFinding[]) {
  return findings.some((finding) => repairSafetyForFinding(finding) === "human_review");
}

export type ClaimReadiness = {
  status: "batch_ready" | "needs_review" | "blocked";
  blockerCount: number;
  warningCount: number;
  summary: string;
};

export function claimReadinessFromFindings(
  findings: ScrubFinding[],
): ClaimReadiness {
  const blockerCount = findings.filter((f) => f.severity === "blocker").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;

  if (blockerCount > 0) {
    return {
      status: "blocked",
      blockerCount,
      warningCount,
      summary: `${blockerCount} blocker${blockerCount === 1 ? "" : "s"} must be fixed before claim submission.`,
    };
  }

  if (warningCount > 0) {
    return {
      status: "needs_review",
      blockerCount,
      warningCount,
      summary: `${warningCount} warning${warningCount === 1 ? "" : "s"} should be reviewed before batching.`,
    };
  }

  return {
    status: "batch_ready",
    blockerCount,
    warningCount,
    summary: "No scrub findings; charge is ready for billing review and batching.",
  };
}

export function calculatePatientBalanceCents(args: {
  patientOwesCents?: number | null;
  expectedReimbursementCents?: number | null;
  patientPaidCents?: number | null;
  patientWriteOffCents?: number | null;
}) {
  const gross =
    args.patientOwesCents ?? args.expectedReimbursementCents ?? 0;
  const paid = args.patientPaidCents ?? 0;
  const writeOff = args.patientWriteOffCents ?? 0;
  return Math.max(0, gross - paid - writeOff);
}
