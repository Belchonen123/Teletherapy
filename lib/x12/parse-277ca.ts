import { hashX12Payload } from "./hash-payload";
import type { NormalizedAcknowledgmentStatus } from "./parse-999";

export type Normalized277CAClaimAcknowledgment = {
  externalClaimId?: string;
  claimId?: string;
  status: NormalizedAcknowledgmentStatus;
  rejectionCategory?: string;
  rejectionReason?: string;
  payerControlNumber?: string;
  clearinghouseTraceId?: string;
};

export type Normalized277CAAcknowledgment = {
  ackType: "277ca";
  status: "accepted" | "rejected" | "partial" | "pending" | "unknown";
  batchControlNumber?: string;
  clearinghouseTraceId?: string;
  claimAcknowledgments: Normalized277CAClaimAcknowledgment[];
  rawPayloadHash?: string;
  payloadPreview?: string;
  source: "raw_x12" | "mock_json" | "vendor_json";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : [];
}

function normalizeClaimStatus(value?: string): NormalizedAcknowledgmentStatus {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === "accepted" ||
    normalized === "accept" ||
    normalized === "a" ||
    normalized === "a1" ||
    normalized === "success"
  ) {
    return "accepted";
  }
  if (
    normalized === "rejected" ||
    normalized === "reject" ||
    normalized === "r" ||
    normalized === "a3" ||
    normalized === "a7" ||
    normalized === "a8" ||
    normalized === "failed"
  ) {
    return "rejected";
  }
  if (
    normalized === "pending" ||
    normalized === "p" ||
    normalized === "a2" ||
    normalized === "in_process"
  ) {
    return "pending";
  }
  return "unknown";
}

function normalizeOverallStatus(
  value?: string,
): Normalized277CAAcknowledgment["status"] {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "partial" || normalized === "partially_accepted") {
    return "partial";
  }
  const claimStatus = normalizeClaimStatus(value);
  if (claimStatus === "accepted") return "accepted";
  if (claimStatus === "rejected") return "rejected";
  if (claimStatus === "pending") return "pending";
  return "unknown";
}

function rollupStatus(
  claims: Normalized277CAClaimAcknowledgment[],
): Normalized277CAAcknowledgment["status"] {
  if (!claims.length) return "unknown";
  const accepted = claims.filter((claim) => claim.status === "accepted").length;
  const rejected = claims.filter((claim) => claim.status === "rejected").length;
  const pending = claims.filter((claim) => claim.status === "pending").length;
  if (pending === claims.length) return "pending";
  if (accepted === claims.length) return "accepted";
  if (rejected === claims.length) return "rejected";
  if (accepted > 0 || rejected > 0) return "partial";
  return "unknown";
}

function parseRaw277CA(payload: string): Normalized277CAAcknowledgment {
  const segments = payload
    .split("~")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const bht = segments.find((segment) => segment.startsWith("BHT*"));
  const trnSegments = segments.filter((segment) => segment.startsWith("TRN*"));
  const stcSegments = segments.filter((segment) => segment.startsWith("STC*"));
  const batchControlNumber = bht?.split("*")[3];
  const claims: Normalized277CAClaimAcknowledgment[] = [];
  const count = Math.max(trnSegments.length, stcSegments.length);

  for (let index = 0; index < count; index += 1) {
    const trnParts = trnSegments[index]?.split("*") ?? [];
    const stcParts = stcSegments[index]?.split("*") ?? [];
    const statusCode = stcParts[1]?.split(":")[0];
    const status = normalizeClaimStatus(statusCode);
    claims.push({
      externalClaimId: trnParts[2],
      status,
      rejectionCategory:
        status === "rejected"
          ? classify277CARejection(stcParts.join(" "))
          : undefined,
      rejectionReason:
        status === "rejected"
          ? stcParts.filter(Boolean).join("*").slice(0, 500) ||
            "277CA rejected the claim."
          : undefined,
      payerControlNumber: status === "accepted" ? trnParts[2] : undefined,
    });
  }

  return {
    ackType: "277ca",
    status: rollupStatus(claims),
    batchControlNumber,
    claimAcknowledgments: claims,
    rawPayloadHash: hashX12Payload(payload),
    payloadPreview: JSON.stringify({
      segments: segments
        .map((segment) => segment.split("*")[0])
        .filter(Boolean)
        .slice(0, 20),
      status: rollupStatus(claims),
      claimCount: claims.length,
      batchControlNumber,
    }),
    source: "raw_x12",
  };
}

function classify277CARejection(text: string) {
  const lower = text.toLowerCase();
  if (lower.includes("subscriber") || lower.includes("member")) {
    return "subscriber_mismatch";
  }
  if (lower.includes("auth") || lower.includes("authorization")) {
    return "missing_authorization";
  }
  if (lower.includes("modifier")) return "coding_modifier";
  if (lower.includes("duplicate")) return "duplicate_claim";
  if (lower.includes("payer") || lower.includes("policy"))
    return "payer_policy";
  return "claim_ack_rejection";
}

function parseClaimStatus(value: unknown): Normalized277CAClaimAcknowledgment {
  if (!isRecord(value)) return { status: "unknown" };
  const rawStatus = asString(value.status) ?? asString(value.claimStatus);
  return {
    claimId: asString(value.claimId),
    externalClaimId:
      asString(value.externalClaimId) ??
      asString(value.patientControlNumber) ??
      asString(value.claimControlNumber),
    status: normalizeClaimStatus(rawStatus),
    rejectionCategory: asString(value.rejectionCategory),
    rejectionReason: asString(value.rejectionReason) ?? asString(value.message),
    payerControlNumber:
      asString(value.payerControlNumber) ??
      asString(value.payerClaimControlNumber),
    clearinghouseTraceId: asString(value.clearinghouseTraceId),
  };
}

export function parse277CAAcknowledgment(
  input: string | unknown,
): Normalized277CAAcknowledgment {
  if (typeof input === "string") return parseRaw277CA(input);

  if (isRecord(input)) {
    const summary = isRecord(input.parsedJsonSummary)
      ? input.parsedJsonSummary
      : undefined;
    const rawClaims = asArray(input.claimStatuses).length
      ? asArray(input.claimStatuses)
      : asArray(summary?.claimStatuses);
    const claimAcknowledgments = rawClaims.map(parseClaimStatus);
    const rawX12 = asString(input.rawX12);
    const inputStatus = normalizeOverallStatus(asString(input.status));
    return {
      ackType: "277ca",
      status:
        inputStatus !== "unknown"
          ? inputStatus
          : rollupStatus(claimAcknowledgments),
      batchControlNumber:
        asString(summary?.batchControlNumber) ??
        asString(input.batchControlNumber),
      clearinghouseTraceId: asString(input.externalTransactionId),
      claimAcknowledgments: claimAcknowledgments.map((claim) => ({
        ...claim,
        clearinghouseTraceId:
          claim.clearinghouseTraceId ?? asString(input.externalTransactionId),
      })),
      rawPayloadHash: rawX12
        ? hashX12Payload(rawX12)
        : hashX12Payload(JSON.stringify(input)),
      payloadPreview: JSON.stringify({
        batchId: asString(input.batchId),
        status: asString(input.status),
        externalTransactionId: asString(input.externalTransactionId),
        claimCount: claimAcknowledgments.length,
        rejected: claimAcknowledgments.filter(
          (claim) => claim.status === "rejected",
        ).length,
      }).slice(0, 1000),
      source: asString(input.batchId) ? "mock_json" : "vendor_json",
    };
  }

  return {
    ackType: "277ca",
    status: "unknown",
    claimAcknowledgments: [],
    payloadPreview: JSON.stringify({ inputType: typeof input }),
    source: "vendor_json",
  };
}
