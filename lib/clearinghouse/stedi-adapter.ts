import { notImplemented, type ClearinghouseAdapter } from "./adapter";
import type {
  ProfessionalClaimValidationInput,
  SubmissionResult,
  ValidationResult,
} from "./types";

export class StediTestAdapter implements ClearinghouseAdapter {
  readonly vendor = "stedi";
  readonly mode = "stedi_test";

  async validateProfessionalClaim(
    _input: ProfessionalClaimValidationInput,
  ): Promise<ValidationResult> {
    void _input;
    throw new Error(
      "Stedi test validation is scaffolded but not connected yet.",
    );
  }

  async submitProfessionalClaimBatch(
    _input: ProfessionalClaimValidationInput,
  ): Promise<SubmissionResult> {
    void _input;
    throw new Error(
      "Stedi test submission is scaffolded but not connected yet.",
    );
  }

  async getFileAcknowledgment(): Promise<never> {
    return notImplemented("Stedi getFileAcknowledgment");
  }

  async getClaimAcknowledgment(): Promise<never> {
    return notImplemented("Stedi getClaimAcknowledgment");
  }

  async getRemittanceReport(): Promise<never> {
    return notImplemented("Stedi getRemittanceReport");
  }

  async checkClaimStatus(): Promise<never> {
    return notImplemented("Stedi checkClaimStatus");
  }
}
