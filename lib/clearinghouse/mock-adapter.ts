import { notImplemented, type ClearinghouseAdapter } from "./adapter";
import {
  createMock277CAResponse,
  createMock835Response,
  createMock999Response,
  submit837ToMockClearinghouse,
} from "./mock-clearinghouse";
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

export class MockClearinghouseAdapter implements ClearinghouseAdapter {
  readonly vendor = "mock";
  readonly mode = "mock";

  async validateProfessionalClaim(
    input: ProfessionalClaimValidationInput,
  ): Promise<ValidationResult> {
    return {
      ok: true,
      vendor: this.vendor,
      mode: this.mode,
      status: "SUCCESS",
      editStatus: "SUCCESS",
      externalTransactionId: `mock-validation-${input.payloadHash.slice(0, 12)}`,
      responseSummary: "Mock validation accepted the synthetic claim payload.",
      rawResponse: { status: "SUCCESS", payloadPreview: input.payloadPreview },
    };
  }

  async submitProfessionalClaimBatch(
    input: ProfessionalClaimValidationInput | Submit837Request,
  ): Promise<SubmissionResult | Submit837Response> {
    if ("claims" in input) return submit837ToMockClearinghouse(input);
    return {
      ok: true,
      status: "submitted",
      responseSummary:
        "Mock batch submission accepted the synthetic validation payload.",
    };
  }

  async getFileAcknowledgment(
    input: Submit837Request,
  ): Promise<Mock999Response> {
    return createMock999Response(input);
  }

  async getClaimAcknowledgment(
    input: Submit837Request,
  ): Promise<Mock277CAResponse> {
    return createMock277CAResponse(input);
  }

  async getRemittanceReport(input: Submit837Request): Promise<Mock835Response> {
    return createMock835Response(input);
  }

  async checkClaimStatus(): Promise<never> {
    return notImplemented("Mock checkClaimStatus");
  }
}
