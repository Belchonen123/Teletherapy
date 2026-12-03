import { notImplemented, type ClearinghouseAdapter } from "./adapter";
import {
  assertNoProductionSubmission,
  assertOptumSandboxConfig,
  requireSyntheticClaimMode,
} from "./config";
import { getOptumSandboxToken } from "./optum-auth";
import type { OptumValidationResponse } from "./optum-types";
import type {
  ProfessionalClaimValidationInput,
  SubmissionResult,
  ValidationResult,
} from "./types";

const VALIDATION_URL =
  "https://sandbox-apigw.optum.com/medicalnetwork/professionalclaims/v3/validation";

function safeErrorSummary(json: OptumValidationResponse, fallback: string) {
  if (typeof json.errors === "string") return json.errors.slice(0, 500);
  if (json.errors) return JSON.stringify(json.errors).slice(0, 500);
  if (json.error_description) return json.error_description.slice(0, 500);
  if (json.error) return json.error.slice(0, 500);
  if (json.message) return json.message.slice(0, 500);
  return fallback;
}

export class OptumSandboxAdapter implements ClearinghouseAdapter {
  readonly vendor = "optum";
  readonly mode = "optum_sandbox";

  async validateProfessionalClaim(
    input: ProfessionalClaimValidationInput,
  ): Promise<ValidationResult> {
    const synthetic = requireSyntheticClaimMode();
    if (synthetic.mode !== "optum_sandbox") {
      throw new Error(
        "Optum validation requires CLEARINGHOUSE_MODE=optum_sandbox.",
      );
    }
    assertNoProductionSubmission();
    assertOptumSandboxConfig();

    const token = await getOptumSandboxToken();
    const response = await fetch(VALIDATION_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input.payload),
      cache: "no-store",
    });

    const responseText = await response.text();
    let json: OptumValidationResponse = {};
    try {
      json = responseText ? JSON.parse(responseText) : {};
    } catch {
      json = {
        status: response.ok ? "UNEXPECTED_RESPONSE" : `HTTP_${response.status}`,
        errors: "Optum sandbox returned a non-JSON validation response.",
      };
    }
    const normalizedStatus = (json.status ?? "").toUpperCase();
    const normalizedEditStatus = (json.editStatus ?? "").toUpperCase();
    const ok =
      response.ok &&
      (normalizedStatus === "SUCCESS" ||
        normalizedEditStatus === "SUCCESS" ||
        normalizedEditStatus === "PASSED");
    const traceId =
      json.meta?.traceId ??
      response.headers.get("x-correlation-id") ??
      response.headers.get("x-request-id") ??
      undefined;
    const correlationId = json.claimReference?.correlationId;
    const errorSummary = safeErrorSummary(json, `HTTP ${response.status}`);

    return {
      ok,
      vendor: this.vendor,
      mode: this.mode,
      status: json.status ?? json.error ?? `HTTP_${response.status}`,
      editStatus: json.editStatus,
      externalTransactionId: correlationId ?? traceId,
      traceId,
      payerId: json.payer?.payerID,
      payerName: json.payer?.payerName,
      responseSummary: ok
        ? `Optum sandbox validation ${json.editStatus ?? json.status}.`
        : `Optum sandbox validation failed with ${json.status ?? json.error ?? response.status}: ${errorSummary}.`,
      rawResponse: json,
    };
  }

  async submitProfessionalClaimBatch(): Promise<SubmissionResult> {
    throw new Error(
      "Optum production or payer submission is intentionally disabled. Use validation only.",
    );
  }

  async getFileAcknowledgment(): Promise<never> {
    return notImplemented("Optum getFileAcknowledgment");
  }

  async getClaimAcknowledgment(): Promise<never> {
    return notImplemented("Optum getClaimAcknowledgment");
  }

  async getRemittanceReport(): Promise<never> {
    return notImplemented("Optum getRemittanceReport");
  }

  async checkClaimStatus(): Promise<never> {
    return notImplemented("Optum checkClaimStatus");
  }
}

export function assertOptumSandboxSelected() {
  assertOptumSandboxConfig();
}
