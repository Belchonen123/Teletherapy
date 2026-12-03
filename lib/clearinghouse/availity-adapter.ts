import { notImplemented, type ClearinghouseAdapter } from "./adapter";
import type {
  ProfessionalClaimValidationInput,
  SubmissionResult,
  ValidationResult,
} from "./types";

export class AvailityDemoAdapter implements ClearinghouseAdapter {
  readonly vendor = "availity";
  readonly mode = "availity_demo";

  async validateProfessionalClaim(
    _input: ProfessionalClaimValidationInput,
  ): Promise<ValidationResult> {
    void _input;
    throw new Error(
      "Availity demo validation is scaffolded but not connected yet.",
    );
  }

  async submitProfessionalClaimBatch(
    _input: ProfessionalClaimValidationInput,
  ): Promise<SubmissionResult> {
    void _input;
    throw new Error(
      "Availity demo submission is scaffolded but not connected yet.",
    );
  }

  async getFileAcknowledgment(): Promise<never> {
    return notImplemented("Availity getFileAcknowledgment");
  }

  async getClaimAcknowledgment(): Promise<never> {
    return notImplemented("Availity getClaimAcknowledgment");
  }

  async getRemittanceReport(): Promise<never> {
    return notImplemented("Availity getRemittanceReport");
  }

  async checkClaimStatus(): Promise<never> {
    return notImplemented("Availity checkClaimStatus");
  }
}
