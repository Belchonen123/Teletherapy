import type { NormalizedAcknowledgmentStatus } from "../x12/parse-999";

export type BatchLifecycleStatus =
  | "draft"
  | "generated"
  | "submitted"
  | "file_accepted"
  | "file_rejected"
  | "partially_accepted"
  | "completed"
  | "cancelled";

export type ClaimLifecycleStatus =
  | "draft"
  | "submitted"
  | "accepted_by_clearinghouse"
  | "rejected_by_clearinghouse"
  | "accepted_by_payer"
  | "rejected_by_payer"
  | "paid"
  | "denied"
  | "voided";

export type BatchItemLifecycleStatus =
  | "queued"
  | "generated"
  | "submitted"
  | "accepted"
  | "rejected"
  | "paid"
  | "denied"
  | "cancelled";

export type RepairRouting = {
  route: "repair_suggestion" | "human_review" | "none";
  safeToSuggestRepair: boolean;
  reason: string;
  riskClass: "billing" | "coverage" | "identity" | "compliance";
};

const HUMAN_REVIEW_PATTERNS = [
  "subscriber",
  "member",
  "identity",
  "auth",
  "authorization",
  "coding",
  "modifier",
  "policy",
  "duplicate",
  "medical necessity",
  "cob",
];

const DETERMINISTIC_REPAIR_PATTERNS = [
  "taxonomy",
  "payer id",
  "place of service",
  "pos",
  "file syntax",
  "control number",
];

export function batchStatusFrom999(
  status: NormalizedAcknowledgmentStatus,
  current: BatchLifecycleStatus,
): BatchLifecycleStatus {
  if (status === "accepted") return "file_accepted";
  if (status === "rejected") return "file_rejected";
  return current;
}

export function claimStatusFrom277CA(
  status: NormalizedAcknowledgmentStatus,
  payerLevel = false,
): ClaimLifecycleStatus | undefined {
  if (status === "accepted") {
    return payerLevel ? "accepted_by_payer" : "accepted_by_clearinghouse";
  }
  if (status === "rejected") {
    return payerLevel ? "rejected_by_payer" : "rejected_by_clearinghouse";
  }
  return undefined;
}

export function batchItemStatusFrom277CA(
  status: NormalizedAcknowledgmentStatus,
): BatchItemLifecycleStatus | undefined {
  if (status === "accepted") return "accepted";
  if (status === "rejected") return "rejected";
  return undefined;
}

export function rollupBatchStatusFromItems(args: {
  acceptedCount: number;
  rejectedCount: number;
  completedCount: number;
  totalCount: number;
  current: BatchLifecycleStatus;
}): BatchLifecycleStatus {
  if (args.totalCount === 0) return args.current;
  if (args.completedCount === args.totalCount) return "completed";
  if (args.rejectedCount > 0 && args.acceptedCount > 0) {
    return "partially_accepted";
  }
  if (args.rejectedCount === args.totalCount) {
    return args.current === "file_accepted" ? "file_accepted" : "file_rejected";
  }
  if (args.acceptedCount === args.totalCount) return "file_accepted";
  return args.current;
}

export function classifyAcknowledgmentRepair(args: {
  ackType: "999" | "277ca";
  status: NormalizedAcknowledgmentStatus;
  rejectionCategory?: string;
  rejectionReason?: string;
  repairAttemptCount: number;
}): RepairRouting {
  if (args.status !== "rejected") {
    return {
      route: "none",
      safeToSuggestRepair: false,
      reason: "Acknowledgment is not rejected.",
      riskClass: "billing",
    };
  }
  if (args.repairAttemptCount >= 2) {
    return {
      route: "human_review",
      safeToSuggestRepair: false,
      reason: "Two repair attempts have already been recorded.",
      riskClass: "billing",
    };
  }

  const text = `${args.rejectionCategory ?? ""} ${args.rejectionReason ?? ""}`
    .toLowerCase()
    .trim();
  if (
    args.ackType === "277ca" &&
    HUMAN_REVIEW_PATTERNS.some((pattern) => text.includes(pattern))
  ) {
    return {
      route: "human_review",
      safeToSuggestRepair: false,
      reason:
        "Claim-level rejection is ambiguous or policy-sensitive and requires human review.",
      riskClass:
        text.includes("subscriber") || text.includes("member")
          ? "identity"
          : text.includes("auth")
            ? "coverage"
            : "billing",
    };
  }

  if (
    args.ackType === "999" ||
    DETERMINISTIC_REPAIR_PATTERNS.some((pattern) => text.includes(pattern))
  ) {
    return {
      route: "repair_suggestion",
      safeToSuggestRepair: true,
      reason: "Rejection appears deterministic enough for a repair suggestion.",
      riskClass: "billing",
    };
  }

  return {
    route: "human_review",
    safeToSuggestRepair: false,
    reason: "Rejection reason is not deterministic enough to repair safely.",
    riskClass: "billing",
  };
}
