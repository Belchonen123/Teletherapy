"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getClearinghouseAdapter } from "@/lib/clearinghouse";
import {
  assertNoProductionSubmission,
  assertVendorCredentialsForMode,
  getClearinghouseMode,
  getOptumSandboxReadiness,
  requireSyntheticClaimMode,
} from "@/lib/clearinghouse/config";
import { buildOptumSyntheticValidationPayload } from "@/lib/clearinghouse/optum-mapper";
import { assertOptumSandboxSelected } from "@/lib/clearinghouse/optum-adapter";
import { getConvexServerClient } from "@/lib/convex-server";

type DetailCharge = {
  cpt: string;
  modifiers?: string[];
  placeOfService?: string | null;
  expectedReimbursementCents?: number | null;
};

type ClaimDetail = {
  claim: {
    _id: Id<"claims">;
    externalClaimId?: string | null;
    payerName?: string | null;
  };
  charges: DetailCharge[];
};

type OptumValidationActionResult = {
  state:
    | "not_configured"
    | "sandbox_ready"
    | "validation_passed"
    | "validation_failed"
    | "http_network_failure"
    | "unexpected_response";
  ok: boolean;
  status: string;
  summary: string;
  transactionId?: string;
  traceId?: string;
  externalTransactionId?: string;
};

function requiredClaimId(formData: FormData) {
  const value = formData.get("claimId");
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Missing claim id.");
  }
  return value.trim() as Id<"claims">;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected response.";
}

function safeResponsePreview(value: unknown) {
  return JSON.stringify(value).slice(0, 4000);
}

export async function validateClaimWithOptumSandbox(
  formData: FormData,
): Promise<OptumValidationActionResult> {
  await requireRole(["supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const readiness = getOptumSandboxReadiness();
  if (!readiness.ready) {
    return {
      state:
        readiness.state === "credentials_missing" ||
        readiness.state === "mock_mode_active"
          ? "not_configured"
          : "unexpected_response",
      ok: false,
      status: readiness.state,
      summary: readiness.summary,
    };
  }

  requireSyntheticClaimMode();
  assertNoProductionSubmission();
  assertOptumSandboxSelected();
  assertVendorCredentialsForMode();

  const claimId = requiredClaimId(formData);
  const convex = getConvexServerClient();
  const detail = (await convex.query(api.claims.getClaimDetailForStaff, {
    actorClerkUserId: userId,
    claimId,
  })) as ClaimDetail | null;

  if (!detail) throw new Error("Claim not found.");
  if (detail.charges.length === 0) throw new Error("Claim has no charges.");
  if (!detail.claim.externalClaimId?.startsWith("synth-")) {
    throw new Error(
      "Optum sandbox validation is limited to synthetic claims with synth-* external IDs.",
    );
  }

  const mapped = buildOptumSyntheticValidationPayload({
    claimId: String(detail.claim._id),
    externalClaimId: detail.claim.externalClaimId,
    payerName: detail.claim.payerName,
    charges: detail.charges.map((charge) => ({
      cpt: charge.cpt,
      modifiers: charge.modifiers ?? [],
      placeOfService: charge.placeOfService,
      expectedReimbursementCents: charge.expectedReimbursementCents,
    })),
  });

  const adapter = getClearinghouseAdapter();
  const startedAt = Date.now();
  try {
    const result = await adapter.validateProfessionalClaim({
      claimId: String(detail.claim._id),
      payload: mapped.payload,
      payloadHash: mapped.payloadHash,
      payloadPreview: mapped.payloadPreview,
    });
    const responseStatus = result.editStatus ?? result.status;
    const latencyMs = Date.now() - startedAt;
    const transactionId = await convex.mutation(
      api.clearinghouseTransactions.record,
      {
        actorClerkUserId: userId,
        vendor: result.vendor,
        mode: getClearinghouseMode() as "optum_sandbox",
        transactionType: "validation",
        direction: "outbound",
        relatedClaimId: claimId,
        payloadHash: mapped.payloadHash,
        payloadPreview: JSON.stringify(mapped.payloadPreview),
        responseStatus,
        responsePreview: safeResponsePreview({
          ok: result.ok,
          status: result.status,
          editStatus: result.editStatus,
          traceId: result.traceId,
          externalTransactionId: result.externalTransactionId,
          payerId: result.payerId,
          payerName: result.payerName,
          responseSummary: result.responseSummary,
        }),
        externalTransactionId: result.externalTransactionId ?? result.traceId,
        idempotencyKey: `optum-validation:${claimId}:${mapped.payloadHash}:${Date.now()}`,
      },
    );
    await convex.mutation(api.agentCost.recordAgentCost, {
      actorClerkUserId: userId,
      workerSlug: "clara",
      workflowKey: "billing.optum_sandbox_validation",
      entityType: "claim",
      entityId: String(claimId),
      model: "optum-professional-claims-validation",
      vendor: "optum",
      costCents: 0,
      latencyMs,
      outcome: result.ok ? "success" : "escalated",
    });

    revalidatePath(`/staff/billing/claims/${claimId}`);
    revalidatePath("/staff/billing/claims");
    revalidatePath("/staff/billing/replay-lab");

    const unexpected =
      (!result.status && !result.editStatus) ||
      result.status === "UNEXPECTED_RESPONSE";
    return {
      state: unexpected
        ? "unexpected_response"
        : result.ok
          ? "validation_passed"
          : "validation_failed",
      ok: result.ok,
      status: responseStatus ?? "unexpected_response",
      summary: result.responseSummary,
      transactionId: String(transactionId),
      traceId: result.traceId,
      externalTransactionId: result.externalTransactionId,
    };
  } catch (error) {
    const message = errorMessage(error);
    const networkFailure =
      error instanceof TypeError ||
      /network|fetch failed|econn|timed?out|socket|dns/i.test(message);
    const latencyMs = Date.now() - startedAt;
    const transactionId = await convex.mutation(
      api.clearinghouseTransactions.record,
      {
        actorClerkUserId: userId,
        vendor: "optum",
        mode: getClearinghouseMode() as "optum_sandbox",
        transactionType: "validation",
        direction: "outbound",
        relatedClaimId: claimId,
        payloadHash: mapped.payloadHash,
        payloadPreview: JSON.stringify(mapped.payloadPreview),
        responseStatus: "unexpected_response",
        responsePreview: safeResponsePreview({
          ok: false,
          errorSummary: message,
          syntheticOnly: true,
        }),
        externalTransactionId: undefined,
        idempotencyKey: `optum-validation-error:${claimId}:${mapped.payloadHash}:${Date.now()}`,
      },
    );
    await convex.mutation(api.agentCost.recordAgentCost, {
      actorClerkUserId: userId,
      workerSlug: "clara",
      workflowKey: "billing.optum_sandbox_validation",
      entityType: "claim",
      entityId: String(claimId),
      model: "optum-professional-claims-validation",
      vendor: "optum",
      costCents: 0,
      latencyMs,
      outcome: "failed",
    });

    revalidatePath(`/staff/billing/claims/${claimId}`);
    revalidatePath("/staff/billing/replay-lab");

    return {
      state: networkFailure ? "http_network_failure" : "unexpected_response",
      ok: false,
      status: networkFailure ? "http_network_failure" : "unexpected_response",
      summary: message,
      transactionId: String(transactionId),
    };
  }
}
