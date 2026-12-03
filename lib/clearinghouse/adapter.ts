import type {
  Mock277CAResponse,
  Mock835Response,
  Mock999Response,
  ProfessionalClaimValidationInput,
  Submit837Request,
  Submit837Response,
  SubmissionResult,
  ValidationResult,
} from "./types";

export interface ClearinghouseAdapter {
  readonly vendor: string;
  readonly mode: string;
  validateProfessionalClaim(
    input: ProfessionalClaimValidationInput,
  ): Promise<ValidationResult>;
  submitProfessionalClaimBatch(
    input: ProfessionalClaimValidationInput | Submit837Request,
  ): Promise<SubmissionResult | Submit837Response>;
  getFileAcknowledgment(
    input: { externalTransactionId: string } | Submit837Request,
  ): Promise<never | Mock999Response>;
  getClaimAcknowledgment(
    input: { externalTransactionId: string } | Submit837Request,
  ): Promise<never | Mock277CAResponse>;
  getRemittanceReport(
    input: { externalTransactionId: string } | Submit837Request,
  ): Promise<never | Mock835Response>;
  checkClaimStatus(input: { externalTransactionId: string }): Promise<never>;
}

export function notImplemented(method: string): never {
  throw new Error(
    `${method} is not implemented for this clearinghouse adapter.`,
  );
}
