import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { makeFunctionReference } from "convex/server";
import type { Id } from "./_generated/dataModel";
import {
  createMock277CAResponse,
  createMock835Response,
  createMock999Response,
  submit837ToMockClearinghouse,
} from "../lib/clearinghouse/mock-clearinghouse";
import type {
  Mock835Line,
  MockClearinghouseScenarioKey,
  Submit837Request,
} from "../lib/clearinghouse/types";
import {
  batchItemStatusFrom277CA,
  batchStatusFrom999,
  claimStatusFrom277CA,
  classifyAcknowledgmentRepair,
  rollupBatchStatusFromItems,
  type BatchLifecycleStatus,
} from "../lib/billing/acknowledgment-status";
import { hashX12Payload } from "../lib/x12/hash-payload";
import { parse277CAAcknowledgment } from "../lib/x12/parse-277ca";
import { parse999Acknowledgment } from "../lib/x12/parse-999";
import { createAgentEscalation } from "./agentEscalationHelpers";
import { insertAgentCost } from "./agentCostHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const createDenialFromEraLineRef = makeFunctionReference<
  "mutation",
  {
    actorClerkUserId: string;
    remittanceLineId: Id<"remittanceLines">;
  },
  unknown
>("denialReplay:createDenialFromEraLine");

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function requireStaff(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
) {
  const actor = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", actorClerkUserId))
    .unique();
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

async function requireAdmin(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
) {
  const actor = await requireStaff(ctx, actorClerkUserId);
  if (actor.role !== "admin") throw new ConvexError("Admin access required.");
  return actor;
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

async function claimEvent(
  ctx: MutationCtx,
  claimId: Id<"claims">,
  actorId: string,
  eventType: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("claimEvents", {
    claimId,
    actorClerkUserId: actorId,
    eventType,
    metadataJson: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function safePreview(value?: string) {
  if (!value) return undefined;
  return value
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted-ssn]")
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "[redacted-date]")
    .replace(/\bTEST-MBR-\d+\b/g, "TEST-MBR-[id]")
    .slice(0, 1000);
}

function shortText(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 500) : undefined;
}

const clearinghouseMode = v.union(
  v.literal("mock"),
  v.literal("optum_sandbox"),
  v.literal("stedi_test"),
  v.literal("availity_demo"),
  v.literal("production"),
);

const batchStatus = v.union(
  v.literal("draft"),
  v.literal("generated"),
  v.literal("submitted"),
  v.literal("file_accepted"),
  v.literal("file_rejected"),
  v.literal("partially_accepted"),
  v.literal("completed"),
  v.literal("cancelled"),
);

const batchItemStatus = v.union(
  v.literal("queued"),
  v.literal("generated"),
  v.literal("submitted"),
  v.literal("accepted"),
  v.literal("rejected"),
  v.literal("paid"),
  v.literal("denied"),
  v.literal("cancelled"),
);

const ackStatus = v.union(
  v.literal("accepted"),
  v.literal("rejected"),
  v.literal("pending"),
  v.literal("unknown"),
);

const remittanceStatus = v.union(
  v.literal("received"),
  v.literal("parsed"),
  v.literal("posted"),
  v.literal("partially_posted"),
  v.literal("review"),
);

const remittanceLineStatus = v.union(
  v.literal("paid"),
  v.literal("partial"),
  v.literal("denied"),
  v.literal("cob"),
  v.literal("overpayment"),
  v.literal("unmatched"),
  v.literal("review"),
);

const mockScenarioKey = v.union(
  v.literal("accept_clean"),
  v.literal("reject_file_syntax_999"),
  v.literal("reject_claim_invalid_subscriber_277ca"),
  v.literal("reject_claim_missing_auth_277ca"),
  v.literal("reject_claim_invalid_modifier_277ca"),
  v.literal("partial_batch_acceptance"),
  v.literal("delayed_277ca"),
  v.literal("payer_paid_full_835"),
  v.literal("payer_partial_patient_resp_835"),
  v.literal("payer_denied_auth_835"),
  v.literal("payer_denied_eligibility_835"),
  v.literal("payer_denied_coding_835"),
  v.literal("duplicate_claim"),
  v.literal("unmatched_era"),
  v.literal("overpayment_risk"),
);

function batchControlNumber() {
  return `BATCH-${Date.now().toString(36).toUpperCase()}`;
}

function safeStringify(value: unknown) {
  return JSON.stringify(value).slice(0, 4000);
}

function parsePayloadInput(args: { rawX12?: string; payloadJson?: string }) {
  if (args.rawX12?.trim()) return args.rawX12;
  if (!args.payloadJson?.trim()) {
    throw new ConvexError("Provide rawX12 or payloadJson.");
  }
  try {
    return JSON.parse(args.payloadJson) as unknown;
  } catch {
    throw new ConvexError("payloadJson must be valid JSON.");
  }
}

function serviceDateIso(ms?: number) {
  return ms ? new Date(ms).toISOString().slice(0, 10) : undefined;
}

async function findBatchItemForClaim(
  ctx: QueryCtx | MutationCtx,
  batchId: Id<"claimBatches">,
  claimId: Id<"claims">,
) {
  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_claim", (q) => q.eq("claimId", claimId))
    .collect();
  return items.find((row) => row.batchId === batchId);
}

async function findBatchItemByExternalClaimId(
  ctx: QueryCtx | MutationCtx,
  batchId: Id<"claimBatches">,
  externalClaimId?: string,
) {
  if (!externalClaimId) return null;
  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_external_claim_id", (q) =>
      q.eq("externalClaimId", externalClaimId),
    )
    .collect();
  return items.find((row) => row.batchId === batchId) ?? null;
}

async function patchBatchStatusFromItems(
  ctx: MutationCtx,
  batchId: Id<"claimBatches">,
) {
  const batch = await ctx.db.get(batchId);
  if (!batch) return;
  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_batch", (q) => q.eq("batchId", batchId))
    .collect();
  const next = rollupBatchStatusFromItems({
    acceptedCount: items.filter((row) => row.itemStatus === "accepted").length,
    rejectedCount: items.filter((row) => row.itemStatus === "rejected").length,
    completedCount: items.filter(
      (row) => row.itemStatus === "paid" || row.itemStatus === "denied",
    ).length,
    totalCount: items.length,
    current: batch.status as BatchLifecycleStatus,
  });
  if (next !== batch.status) {
    await ctx.db.patch(batchId, { status: next, updatedAt: Date.now() });
  }
}

async function countAckRepairAttempts(
  ctx: QueryCtx | MutationCtx,
  claimId: Id<"claims">,
) {
  const events = await ctx.db
    .query("claimEvents")
    .withIndex("by_claim", (q) => q.eq("claimId", claimId))
    .collect();
  return events.filter((event) => event.eventType === "ack_repair_suggested")
    .length;
}

async function escalateAcknowledgmentReview(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claimId: Id<"claims">;
    ackType: "999" | "277ca";
    rejectionCategory?: string;
    rejectionReason?: string;
    riskClass: "billing" | "coverage" | "identity" | "compliance";
    reason: string;
  },
) {
  const escalationId = await createAgentEscalation(ctx, {
    workerSlug: "clara",
    workflowKey: "billing.claim_acknowledgment_review",
    entityType: "claim",
    entityId: String(args.claimId),
    riskClass: args.riskClass,
    urgency: args.riskClass === "identity" ? "same_day" : "routine",
    summary: `${args.ackType} rejection requires billing review.`,
    evidenceJson: JSON.stringify({
      claimId: String(args.claimId),
      ackType: args.ackType,
      rejectionCategory: args.rejectionCategory ?? null,
      rejectionReason: args.rejectionReason ?? null,
      reason: args.reason,
    }),
    recommendedAction:
      "Review payer or clearinghouse rejection before retrying or repairing the claim.",
    assignedRole: "billing",
    createdAt: Date.now(),
  });
  await ctx.db.patch(args.claimId, { escalationId, updatedAt: Date.now() });
  await claimEvent(
    ctx,
    args.claimId,
    args.actorClerkUserId,
    "ack_review_escalated",
    {
      escalationId: String(escalationId),
      ackType: args.ackType,
      rejectionCategory: args.rejectionCategory ?? null,
    },
  );
  return escalationId;
}

async function createMockSubmitRequest(
  ctx: QueryCtx | MutationCtx,
  batchId: Id<"claimBatches">,
  scenarioKey?: MockClearinghouseScenarioKey,
): Promise<Submit837Request> {
  const batch = await ctx.db.get(batchId);
  if (!batch) throw new ConvexError("Claim batch not found.");
  if (batch.mode !== "mock" || batch.vendor !== "mock") {
    throw new ConvexError("Mock clearinghouse requires a mock claim batch.");
  }

  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_batch", (q) => q.eq("batchId", batchId))
    .collect();
  if (!items.length) throw new ConvexError("Batch has no claim items.");

  const claims = [];
  for (const item of items) {
    const claim = await ctx.db.get(item.claimId);
    if (!claim) continue;
    const charges = await Promise.all(
      claim.chargeIds.map((chargeId) => ctx.db.get(chargeId)),
    );
    const presentCharges = charges.filter(
      (charge): charge is NonNullable<typeof charge> => charge !== null,
    );
    const billedCents = presentCharges.reduce(
      (sum, charge) => sum + (charge.expectedReimbursementCents ?? 15000),
      0,
    );
    claims.push({
      claimId: String(claim._id),
      externalClaimId: item.externalClaimId,
      billedCents,
      cpt: presentCharges[0]?.cpt,
      serviceDate: serviceDateIso(claim.earliestDosUtcMs),
    });
  }

  return {
    batchId: String(batch._id),
    batchControlNumber: batch.batchControlNumber,
    scenarioKey,
    payloadHash:
      batch.generated837PayloadHash ??
      hashX12Payload(`${batch.batchControlNumber}:${claims.length}`),
    payloadPreview: batch.generated837PayloadPreview,
    claims,
  };
}

async function recordTransaction(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    transactionType: "837p" | "999" | "277ca" | "835" | "validation" | "status";
    direction: "outbound" | "inbound";
    batchId: Id<"claimBatches">;
    claimId?: Id<"claims">;
    payloadHash: string;
    payloadPreview?: string;
    responseStatus?: string;
    responsePreview?: string;
    externalTransactionId?: string;
    idempotencyKey: string;
  },
) {
  const batch = await ctx.db.get(args.batchId);
  await ctx.db.insert("clearinghouseTransactions", {
    vendor: batch?.vendor ?? "mock",
    mode: batch?.mode ?? "mock",
    transactionType: args.transactionType,
    direction: args.direction,
    relatedClaimId: args.claimId,
    relatedBatchId: String(args.batchId),
    payloadHash: args.payloadHash,
    payloadPreview: args.payloadPreview?.slice(0, 4000),
    responseStatus: args.responseStatus?.slice(0, 120),
    responsePreview: args.responsePreview?.slice(0, 4000),
    externalTransactionId: args.externalTransactionId?.slice(0, 240),
    idempotencyKey: args.idempotencyKey.slice(0, 240),
    createdByClerkUserId: args.actorClerkUserId,
    createdAt: Date.now(),
  });
}

async function recordMockClearinghouseCost(
  ctx: MutationCtx,
  args: {
    workflowKey: string;
    batchId: Id<"claimBatches">;
    outcome?: "success" | "failed" | "escalated" | "human_review" | "avoided";
    latencyMs?: number;
  },
) {
  await insertAgentCost(ctx, {
    workerSlug: "clara",
    workflowKey: args.workflowKey,
    entityType: "claimBatch",
    entityId: String(args.batchId),
    vendor: "mock",
    model: "mock-clearinghouse",
    costCents: 0,
    latencyMs: args.latencyMs,
    outcome: args.outcome ?? "success",
  });
}

async function patchBatchRollup(ctx: MutationCtx, batchId: Id<"claimBatches">) {
  const batch = await ctx.db.get(batchId);
  if (!batch) return;
  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_batch", (q) => q.eq("batchId", batchId))
    .collect();
  if (!items.length) return;

  const rejectedCount = items.filter((row) => row.itemStatus === "rejected").length;
  const acceptedCount = items.filter((row) => row.itemStatus === "accepted").length;
  const completedCount = items.filter(
    (row) => row.itemStatus === "paid" || row.itemStatus === "denied",
  ).length;
  const deliveredCount = acceptedCount + completedCount;

  const next =
    completedCount === items.length
      ? "completed"
      : rejectedCount > 0 && deliveredCount > 0
        ? "partially_accepted"
        : rejectedCount === items.length
          ? batch.status === "file_accepted"
            ? "file_accepted"
            : "file_rejected"
          : acceptedCount === items.length
            ? "file_accepted"
            : batch.status;

  if (next !== batch.status) {
    await ctx.db.patch(batchId, { status: next, updatedAt: Date.now() });
  }
}

function reviewRiskForCategory(category?: string) {
  const text = (category ?? "").toLowerCase();
  if (text.includes("subscriber") || text.includes("member")) return "identity";
  if (text.includes("auth") || text.includes("eligibility")) return "coverage";
  return "billing";
}

async function escalateMockClaimReview(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claimId: Id<"claims">;
    workflowKey: string;
    summary: string;
    recommendedAction: string;
    riskClass?: "billing" | "coverage" | "identity" | "compliance";
    evidence: Record<string, unknown>;
  },
) {
  const escalationId = await createAgentEscalation(ctx, {
    workerSlug: "clara",
    workflowKey: args.workflowKey,
    entityType: "claim",
    entityId: String(args.claimId),
    riskClass: args.riskClass ?? "billing",
    urgency: args.riskClass === "identity" ? "same_day" : "routine",
    summary: args.summary,
    evidenceJson: safeStringify(args.evidence),
    recommendedAction: args.recommendedAction,
    assignedRole: "billing",
    createdAt: Date.now(),
  });
  await ctx.db.patch(args.claimId, { escalationId, updatedAt: Date.now() });
  await claimEvent(
    ctx,
    args.claimId,
    args.actorClerkUserId,
    "mock_clearinghouse_review_escalated",
    {
      escalationId: String(escalationId),
      workflowKey: args.workflowKey,
    },
  );
  return escalationId;
}

async function escalateMockBatchReview(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    batchId: Id<"claimBatches">;
    workflowKey: string;
    summary: string;
    recommendedAction: string;
    evidence: Record<string, unknown>;
  },
) {
  await createAgentEscalation(ctx, {
    workerSlug: "clara",
    workflowKey: args.workflowKey,
    entityType: "claimBatch",
    entityId: String(args.batchId),
    riskClass: "billing",
    urgency: "routine",
    summary: args.summary,
    evidenceJson: safeStringify(args.evidence),
    recommendedAction: args.recommendedAction,
    assignedRole: "billing",
    createdAt: Date.now(),
  });
}

async function acceptedEraRequest(
  ctx: QueryCtx | MutationCtx,
  batchId: Id<"claimBatches">,
  request: Submit837Request,
): Promise<Submit837Request> {
  const items = await ctx.db
    .query("claimBatchItems")
    .withIndex("by_batch", (q) => q.eq("batchId", batchId))
    .collect();
  const acceptedClaimIds = new Set(
    items
      .filter(
        (item) =>
          item.itemStatus === "accepted" ||
          item.itemStatus === "paid" ||
          item.itemStatus === "denied",
      )
      .map((item) => String(item.claimId)),
  );
  const claims = request.claims.filter((claim) =>
    acceptedClaimIds.has(claim.claimId),
  );
  if (!claims.length) {
    throw new ConvexError(
      "Mock 835 cannot be fetched until at least one claim is accepted by 277CA.",
    );
  }
  return { ...request, claims };
}

export const createClaimBatch = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchControlNumber: v.optional(v.string()),
    mode: clearinghouseMode,
    vendor: v.string(),
    status: v.optional(batchStatus),
    generated837PayloadHash: v.optional(v.string()),
    generated837PayloadPreview: v.optional(v.string()),
    submittedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const id = await ctx.db.insert("claimBatches", {
      batchControlNumber:
        args.batchControlNumber?.trim().slice(0, 80) || batchControlNumber(),
      mode: args.mode,
      vendor: args.vendor.trim().slice(0, 80),
      status: args.status ?? "draft",
      generated837PayloadHash: shortText(args.generated837PayloadHash),
      generated837PayloadPreview: safePreview(args.generated837PayloadPreview),
      submittedAt: args.submittedAt,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_batch.created",
      "claimBatch",
      String(id),
      {
        mode: args.mode,
        vendor: args.vendor,
        status: args.status ?? "draft",
      },
    );
    return id;
  },
});

export const addClaimsToBatch = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    claimIds: v.array(v.id("claims")),
    itemStatus: v.optional(batchItemStatus),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");
    if (batch.status === "cancelled" || batch.status === "completed") {
      throw new ConvexError("Cannot add claims to a closed batch.");
    }

    const now = Date.now();
    const created: Id<"claimBatchItems">[] = [];
    for (const claimId of Array.from(new Set(args.claimIds))) {
      const claim = await ctx.db.get(claimId);
      if (!claim) throw new ConvexError("Claim not found.");
      const existing = await ctx.db
        .query("claimBatchItems")
        .withIndex("by_claim", (q) => q.eq("claimId", claimId))
        .collect();
      if (existing.some((row) => row.batchId === args.batchId)) continue;

      const itemId = await ctx.db.insert("claimBatchItems", {
        batchId: args.batchId,
        claimId,
        externalClaimId:
          claim.externalClaimId ?? `claim-${String(claimId).slice(-12)}`,
        itemStatus: args.itemStatus ?? "queued",
        rejectionCategory: undefined,
        rejectionReason: undefined,
        createdAt: now,
        updatedAt: now,
      });
      created.push(itemId);
      await claimEvent(
        ctx,
        claimId,
        args.actorClerkUserId,
        "batch_item_added",
        {
          batchId: String(args.batchId),
          batchControlNumber: batch.batchControlNumber,
        },
      );
    }

    await ctx.db.patch(args.batchId, { updatedAt: now });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_batch.claims_added",
      "claimBatch",
      String(args.batchId),
      {
        addedCount: created.length,
      },
    );
    return {
      batchId: args.batchId,
      addedCount: created.length,
      itemIds: created,
    };
  },
});

export const listClaimBatches = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(batchStatus),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 50)));
    if (args.status) {
      return await ctx.db
        .query("claimBatches")
        .withIndex("by_status", (q) =>
          q.eq("status", args.status!).gte("updatedAt", 0),
        )
        .order("desc")
        .take(limit);
    }
    return await ctx.db
      .query("claimBatches")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
  },
});

export const getClaimBatchDetail = query({
  args: { actorClerkUserId: v.string(), batchId: v.id("claimBatches") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");
    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    const acknowledgments = await ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    return { batch, items, acknowledgments };
  },
});

export const recordClaimAcknowledgment = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    claimId: v.optional(v.id("claims")),
    ackType: v.union(v.literal("999"), v.literal("277ca")),
    status: ackStatus,
    rejectionCategory: v.optional(v.string()),
    rejectionReason: v.optional(v.string()),
    payerControlNumber: v.optional(v.string()),
    clearinghouseTraceId: v.optional(v.string()),
    rawPayloadHash: v.optional(v.string()),
    payloadPreview: v.optional(v.string()),
    receivedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");
    if (args.claimId) {
      const claim = await ctx.db.get(args.claimId);
      if (!claim) throw new ConvexError("Claim not found.");
    }

    const now = Date.now();
    const id = await ctx.db.insert("claimAcknowledgments", {
      claimId: args.claimId,
      batchId: args.batchId,
      ackType: args.ackType,
      status: args.status,
      rejectionCategory: shortText(args.rejectionCategory),
      rejectionReason: shortText(args.rejectionReason),
      payerControlNumber: shortText(args.payerControlNumber),
      clearinghouseTraceId: shortText(args.clearinghouseTraceId),
      rawPayloadHash: shortText(args.rawPayloadHash),
      payloadPreview: safePreview(args.payloadPreview),
      receivedAt: args.receivedAt ?? now,
      createdAt: now,
    });

    if (args.ackType === "999") {
      await ctx.db.patch(args.batchId, {
        status:
          args.status === "accepted"
            ? "file_accepted"
            : args.status === "rejected"
              ? "file_rejected"
              : batch.status,
        updatedAt: now,
      });
    }

    if (args.claimId) {
      const items = await ctx.db
        .query("claimBatchItems")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId!))
        .collect();
      const batchItem = items.find((row) => row.batchId === args.batchId);
      if (batchItem) {
        await ctx.db.patch(batchItem._id, {
          itemStatus:
            args.status === "accepted"
              ? "accepted"
              : args.status === "rejected"
                ? "rejected"
                : batchItem.itemStatus,
          rejectionCategory: shortText(args.rejectionCategory),
          rejectionReason: shortText(args.rejectionReason),
          updatedAt: now,
        });
      }

      if (args.ackType === "277ca") {
        await ctx.db.patch(args.claimId, {
          status:
            args.status === "accepted"
              ? "accepted_by_clearinghouse"
              : args.status === "rejected"
                ? "rejected_by_clearinghouse"
                : (await ctx.db.get(args.claimId))?.status,
          acceptedAt: args.status === "accepted" ? now : undefined,
          rejectedAt: args.status === "rejected" ? now : undefined,
          rejectionReason:
            args.status === "rejected"
              ? shortText(args.rejectionReason)
              : undefined,
          updatedAt: now,
        });
      }

      await claimEvent(
        ctx,
        args.claimId,
        args.actorClerkUserId,
        `${args.ackType}_received`,
        {
          batchId: String(args.batchId),
          status: args.status,
          rejectionCategory: args.rejectionCategory ?? null,
        },
      );
    }

    await patchBatchRollup(ctx, args.batchId);
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_acknowledgment.recorded",
      "claimAcknowledgment",
      String(id),
      {
        batchId: String(args.batchId),
        claimId: args.claimId ? String(args.claimId) : null,
        ackType: args.ackType,
        status: args.status,
      },
    );
    return id;
  },
});

export const listAcknowledgmentsForClaim = query({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 50)));
    return await ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
      .order("desc")
      .take(limit);
  },
});

export const ingest999Acknowledgment = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    rawX12: v.optional(v.string()),
    payloadJson: v.optional(v.string()),
    receivedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");

    const parsed = parse999Acknowledgment(parsePayloadInput(args));
    const now = Date.now();
    const receivedAt = args.receivedAt ?? now;
    const ackId = await ctx.db.insert("claimAcknowledgments", {
      claimId: undefined,
      batchId: args.batchId,
      ackType: "999",
      status: parsed.status,
      rejectionCategory: shortText(parsed.rejectionCategory),
      rejectionReason: shortText(parsed.rejectionReason),
      payerControlNumber: undefined,
      clearinghouseTraceId: shortText(parsed.clearinghouseTraceId),
      rawPayloadHash: shortText(parsed.rawPayloadHash),
      payloadPreview: safePreview(parsed.payloadPreview),
      receivedAt,
      createdAt: now,
    });

    await ctx.db.patch(args.batchId, {
      status: batchStatusFrom999(
        parsed.status,
        batch.status as BatchLifecycleStatus,
      ),
      updatedAt: now,
    });

    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();

    if (parsed.status === "rejected") {
      for (const item of items) {
        await ctx.db.patch(item._id, {
          itemStatus: "rejected",
          rejectionCategory: shortText(parsed.rejectionCategory),
          rejectionReason: shortText(parsed.rejectionReason),
          updatedAt: now,
        });
        await ctx.db.patch(item.claimId, {
          status: "rejected_by_clearinghouse",
          rejectedAt: now,
          rejectionReason: shortText(parsed.rejectionReason),
          updatedAt: now,
        });
        await claimEvent(
          ctx,
          item.claimId,
          args.actorClerkUserId,
          "999_file_rejected",
          {
            batchId: String(args.batchId),
            acknowledgmentId: String(ackId),
            rejectionCategory: parsed.rejectionCategory ?? null,
          },
        );
      }
    } else {
      for (const item of items) {
        await claimEvent(
          ctx,
          item.claimId,
          args.actorClerkUserId,
          "999_received",
          {
            batchId: String(args.batchId),
            acknowledgmentId: String(ackId),
            status: parsed.status,
          },
        );
      }
    }

    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "999",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash:
        parsed.rawPayloadHash ??
        hashX12Payload(`${args.batchId}:999:${receivedAt}`),
      payloadPreview: parsed.payloadPreview,
      responseStatus: parsed.status,
      responsePreview: parsed.payloadPreview,
      externalTransactionId: parsed.clearinghouseTraceId,
      idempotencyKey: `ingest-999:${args.batchId}:${receivedAt}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_acknowledgment.999_ingested",
      "claimBatch",
      String(args.batchId),
      {
        status: parsed.status,
        acknowledgmentId: String(ackId),
        source: parsed.source,
      },
    );
    return { acknowledgmentId: ackId, parsed };
  },
});

export const ingest277CAAcknowledgment = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    rawX12: v.optional(v.string()),
    payloadJson: v.optional(v.string()),
    receivedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");

    const parsed = parse277CAAcknowledgment(parsePayloadInput(args));
    const now = Date.now();
    const receivedAt = args.receivedAt ?? now;
    const inserted: Id<"claimAcknowledgments">[] = [];

    for (const claimAck of parsed.claimAcknowledgments) {
      const item = claimAck.claimId
        ? await findBatchItemForClaim(
            ctx,
            args.batchId,
            claimAck.claimId as Id<"claims">,
          )
        : await findBatchItemByExternalClaimId(
            ctx,
            args.batchId,
            claimAck.externalClaimId,
          );
      if (!item) continue;

      const ackId = await ctx.db.insert("claimAcknowledgments", {
        claimId: item.claimId,
        batchId: args.batchId,
        ackType: "277ca",
        status: claimAck.status,
        rejectionCategory: shortText(claimAck.rejectionCategory),
        rejectionReason: shortText(claimAck.rejectionReason),
        payerControlNumber: shortText(claimAck.payerControlNumber),
        clearinghouseTraceId: shortText(
          claimAck.clearinghouseTraceId ?? parsed.clearinghouseTraceId,
        ),
        rawPayloadHash: shortText(parsed.rawPayloadHash),
        payloadPreview: safePreview(
          JSON.stringify({
            externalClaimId: claimAck.externalClaimId,
            status: claimAck.status,
            rejectionCategory: claimAck.rejectionCategory,
          }),
        ),
        receivedAt,
        createdAt: now,
      });
      inserted.push(ackId);

      const itemStatus = batchItemStatusFrom277CA(claimAck.status);
      if (itemStatus) {
        await ctx.db.patch(item._id, {
          itemStatus,
          rejectionCategory: shortText(claimAck.rejectionCategory),
          rejectionReason: shortText(claimAck.rejectionReason),
          updatedAt: now,
        });
      }

      const claimStatus = claimStatusFrom277CA(claimAck.status);
      if (claimStatus) {
        await ctx.db.patch(item.claimId, {
          status: claimStatus,
          acceptedAt: claimAck.status === "accepted" ? now : undefined,
          rejectedAt: claimAck.status === "rejected" ? now : undefined,
          rejectionReason:
            claimAck.status === "rejected"
              ? shortText(claimAck.rejectionReason)
              : undefined,
          updatedAt: now,
        });
      }

      await claimEvent(
        ctx,
        item.claimId,
        args.actorClerkUserId,
        "277ca_received",
        {
          batchId: String(args.batchId),
          acknowledgmentId: String(ackId),
          status: claimAck.status,
          rejectionCategory: claimAck.rejectionCategory ?? null,
        },
      );
    }

    await patchBatchStatusFromItems(ctx, args.batchId);
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "277ca",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash:
        parsed.rawPayloadHash ??
        hashX12Payload(`${args.batchId}:277ca:${receivedAt}`),
      payloadPreview: parsed.payloadPreview,
      responseStatus: parsed.status,
      responsePreview: parsed.payloadPreview,
      externalTransactionId: parsed.clearinghouseTraceId,
      idempotencyKey: `ingest-277ca:${args.batchId}:${receivedAt}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_acknowledgment.277ca_ingested",
      "claimBatch",
      String(args.batchId),
      {
        status: parsed.status,
        acknowledgmentCount: inserted.length,
        source: parsed.source,
      },
    );
    return { acknowledgmentIds: inserted, parsed };
  },
});

export const applyAcknowledgmentToClaims = mutation({
  args: { actorClerkUserId: v.string(), batchId: v.id("claimBatches") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Claim batch not found.");
    const now = Date.now();
    const acknowledgments = await ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    const latestByClaim = new Map<string, (typeof acknowledgments)[number]>();
    const latest999 = acknowledgments
      .filter((ack) => ack.ackType === "999")
      .sort((a, b) => b.receivedAt - a.receivedAt)[0];

    if (latest999) {
      await ctx.db.patch(args.batchId, {
        status: batchStatusFrom999(
          latest999.status,
          batch.status as BatchLifecycleStatus,
        ),
        updatedAt: now,
      });
    }

    for (const ack of acknowledgments.filter(
      (row) => row.ackType === "277ca" && row.claimId,
    )) {
      const key = String(ack.claimId);
      const current = latestByClaim.get(key);
      if (!current || ack.receivedAt > current.receivedAt) {
        latestByClaim.set(key, ack);
      }
    }

    let appliedCount = 0;
    for (const ack of latestByClaim.values()) {
      if (!ack.claimId) continue;
      const item = await findBatchItemForClaim(ctx, args.batchId, ack.claimId);
      const itemStatus = batchItemStatusFrom277CA(ack.status);
      if (item && itemStatus) {
        await ctx.db.patch(item._id, {
          itemStatus,
          rejectionCategory: ack.rejectionCategory,
          rejectionReason: ack.rejectionReason,
          updatedAt: now,
        });
      }
      const claimStatus = claimStatusFrom277CA(ack.status);
      if (claimStatus) {
        await ctx.db.patch(ack.claimId, {
          status: claimStatus,
          acceptedAt: ack.status === "accepted" ? now : undefined,
          rejectedAt: ack.status === "rejected" ? now : undefined,
          rejectionReason:
            ack.status === "rejected" ? ack.rejectionReason : undefined,
          updatedAt: now,
        });
        appliedCount += 1;
      }
    }

    await patchBatchStatusFromItems(ctx, args.batchId);
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_acknowledgment.applied",
      "claimBatch",
      String(args.batchId),
      { appliedCount },
    );
    return { appliedCount };
  },
});

export const listRejectedAcknowledgments = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_status", (q) => q.eq("status", "rejected"))
      .order("desc")
      .take(limit);
    const enriched = [];
    for (const ack of rows) {
      const batch = await ctx.db.get(ack.batchId);
      const claim = ack.claimId ? await ctx.db.get(ack.claimId) : null;
      enriched.push({ acknowledgment: ack, batch, claim });
    }
    return enriched;
  },
});

export const retryRejectedClaimIfSafe = mutation({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");

    const rejected = await ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
      .collect();
    const latestRejected = rejected
      .filter((ack) => ack.status === "rejected")
      .sort((a, b) => b.receivedAt - a.receivedAt)[0];
    if (!latestRejected) {
      return {
        status: "not_rejected",
        message: "No rejected acknowledgment found.",
      };
    }

    const attempts = await countAckRepairAttempts(ctx, args.claimId);
    const routing = classifyAcknowledgmentRepair({
      ackType: latestRejected.ackType,
      status: latestRejected.status,
      rejectionCategory: latestRejected.rejectionCategory,
      rejectionReason: latestRejected.rejectionReason,
      repairAttemptCount: attempts,
    });

    if (routing.route !== "repair_suggestion") {
      const escalationId = await escalateAcknowledgmentReview(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        claimId: args.claimId,
        ackType: latestRejected.ackType,
        rejectionCategory: latestRejected.rejectionCategory,
        rejectionReason: latestRejected.rejectionReason,
        riskClass: routing.riskClass,
        reason: routing.reason,
      });
      return {
        status: "blocked_human_review",
        escalationId,
        reason: routing.reason,
      };
    }

    const nextAttempt = attempts + 1;
    await claimEvent(
      ctx,
      args.claimId,
      args.actorClerkUserId,
      "ack_repair_suggested",
      {
        attempt: nextAttempt,
        acknowledgmentId: String(latestRejected._id),
        rejectionCategory: latestRejected.rejectionCategory ?? null,
        rejectionReason: latestRejected.rejectionReason ?? null,
        suggestion:
          "Review deterministic clearinghouse rejection and rebuild claim payload in test mode before retry.",
      },
    );
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim_acknowledgment.repair_suggested",
      "claim",
      String(args.claimId),
      {
        attempt: nextAttempt,
        acknowledgmentId: String(latestRejected._id),
      },
    );
    return {
      status: "repair_suggested",
      attempt: nextAttempt,
      maxAttempts: 2,
      reason: routing.reason,
    };
  },
});

export const recordRemittanceReport = mutation({
  args: {
    actorClerkUserId: v.string(),
    vendor: v.string(),
    mode: clearinghouseMode,
    eraTraceId: v.string(),
    checkOrEftNumber: v.optional(v.string()),
    payerName: v.optional(v.string()),
    receivedAt: v.optional(v.number()),
    totalPaidCents: v.number(),
    status: v.optional(remittanceStatus),
    rawPayloadHash: v.optional(v.string()),
    payloadPreview: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const id = await ctx.db.insert("remittanceReports", {
      vendor: args.vendor.trim().slice(0, 80),
      mode: args.mode,
      eraTraceId: args.eraTraceId.trim().slice(0, 120),
      checkOrEftNumber: shortText(args.checkOrEftNumber),
      payerName: shortText(args.payerName),
      receivedAt: args.receivedAt ?? now,
      totalPaidCents: Math.max(0, Math.round(args.totalPaidCents)),
      status: args.status ?? "received",
      rawPayloadHash: shortText(args.rawPayloadHash),
      payloadPreview: safePreview(args.payloadPreview),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "remittance_report.recorded",
      "remittanceReport",
      String(id),
      {
        vendor: args.vendor,
        mode: args.mode,
        status: args.status ?? "received",
        totalPaidCents: Math.max(0, Math.round(args.totalPaidCents)),
      },
    );
    return id;
  },
});

export const recordRemittanceLine = mutation({
  args: {
    actorClerkUserId: v.string(),
    remittanceReportId: v.id("remittanceReports"),
    claimId: v.optional(v.id("claims")),
    externalClaimId: v.string(),
    serviceDate: v.optional(v.string()),
    cpt: v.optional(v.string()),
    billedCents: v.number(),
    allowedCents: v.optional(v.number()),
    paidCents: v.number(),
    adjustmentCents: v.optional(v.number()),
    patientResponsibilityCents: v.optional(v.number()),
    carcCodes: v.optional(v.array(v.string())),
    rarcCodes: v.optional(v.array(v.string())),
    status: remittanceLineStatus,
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const report = await ctx.db.get(args.remittanceReportId);
    if (!report) throw new ConvexError("Remittance report not found.");
    if (args.claimId) {
      const claim = await ctx.db.get(args.claimId);
      if (!claim) throw new ConvexError("Claim not found.");
    }

    const now = Date.now();
    const id = await ctx.db.insert("remittanceLines", {
      remittanceReportId: args.remittanceReportId,
      claimId: args.claimId,
      externalClaimId: args.externalClaimId.trim().slice(0, 120),
      serviceDate: shortText(args.serviceDate),
      cpt: shortText(args.cpt),
      billedCents: Math.max(0, Math.round(args.billedCents)),
      allowedCents:
        args.allowedCents === undefined
          ? undefined
          : Math.max(0, Math.round(args.allowedCents)),
      paidCents: Math.max(0, Math.round(args.paidCents)),
      adjustmentCents:
        args.adjustmentCents === undefined
          ? undefined
          : Math.round(args.adjustmentCents),
      patientResponsibilityCents:
        args.patientResponsibilityCents === undefined
          ? undefined
          : Math.max(0, Math.round(args.patientResponsibilityCents)),
      carcCodes: args.carcCodes?.map((code) => code.slice(0, 20)),
      rarcCodes: args.rarcCodes?.map((code) => code.slice(0, 20)),
      status: args.status,
      createdAt: now,
    });

    if (args.claimId) {
      const claimStatus =
        args.status === "paid"
          ? "paid"
          : args.status === "partial"
            ? "accepted_by_payer"
            : args.status === "denied"
              ? "denied"
              : null;
      if (claimStatus) {
        await ctx.db.patch(args.claimId, {
          status: claimStatus,
          denialCodesJson:
            args.status === "denied"
              ? JSON.stringify({
                  carc: args.carcCodes ?? [],
                  rarc: args.rarcCodes ?? [],
                })
              : undefined,
          denialReasonText:
            args.status === "denied" ? "Denied on remittance line." : undefined,
          denialReceivedAt:
            args.status === "denied" ? report.receivedAt : undefined,
          updatedAt: now,
        });
      }

      const items = await ctx.db
        .query("claimBatchItems")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId!))
        .collect();
      for (const item of items) {
        await ctx.db.patch(item._id, {
          itemStatus:
            args.status === "denied"
              ? "denied"
              : args.status === "paid" || args.status === "partial"
                ? "paid"
                : item.itemStatus,
          updatedAt: now,
        });
        await patchBatchRollup(ctx, item.batchId);
      }

      await claimEvent(
        ctx,
        args.claimId,
        args.actorClerkUserId,
        "835_line_recorded",
        {
          remittanceReportId: String(args.remittanceReportId),
          remittanceLineId: String(id),
          status: args.status,
          paidCents: Math.max(0, Math.round(args.paidCents)),
          patientResponsibilityCents: args.patientResponsibilityCents ?? null,
        },
      );
    }

    await audit(
      ctx,
      args.actorClerkUserId,
      "remittance_line.recorded",
      "remittanceLine",
      String(id),
      {
        remittanceReportId: String(args.remittanceReportId),
        claimId: args.claimId ? String(args.claimId) : null,
        status: args.status,
      },
    );
    return id;
  },
});

export const listRemittanceReports = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(remittanceStatus),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 50)));
    if (args.status) {
      return await ctx.db
        .query("remittanceReports")
        .withIndex("by_status", (q) =>
          q.eq("status", args.status!).gte("createdAt", 0),
        )
        .order("desc")
        .take(limit);
    }
    return await ctx.db
      .query("remittanceReports")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
  },
});

export const getClaimLifecycle = query({
  args: { actorClerkUserId: v.string(), claimId: v.id("claims") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");

    const [
      claimEvents,
      batchItems,
      acknowledgments,
      remittanceLines,
      transactions,
    ] = await Promise.all([
      ctx.db
        .query("claimEvents")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
        .collect(),
      ctx.db
        .query("claimBatchItems")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
        .collect(),
      ctx.db
        .query("claimAcknowledgments")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
        .collect(),
      ctx.db
        .query("remittanceLines")
        .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
        .collect(),
      ctx.db
        .query("clearinghouseTransactions")
        .withIndex("by_claim", (q) => q.eq("relatedClaimId", args.claimId))
        .collect(),
    ]);

    const batches = await Promise.all(
      batchItems.map((item) => ctx.db.get(item.batchId)),
    );
    const remittanceReports = await Promise.all(
      remittanceLines.map((line) => ctx.db.get(line.remittanceReportId)),
    );

    const timeline = [
      ...claimEvents.map((row) => ({
        at: row.createdAt,
        type: "claim_event",
        label: row.eventType,
        recordId: String(row._id),
      })),
      ...batchItems.map((row) => ({
        at: row.createdAt,
        type: "batch_item",
        label: row.itemStatus,
        recordId: String(row._id),
      })),
      ...acknowledgments.map((row) => ({
        at: row.receivedAt,
        type: "acknowledgment",
        label: `${row.ackType}:${row.status}`,
        recordId: String(row._id),
      })),
      ...remittanceLines.map((row) => ({
        at: row.createdAt,
        type: "remittance_line",
        label: row.status,
        recordId: String(row._id),
      })),
      ...transactions.map((row) => ({
        at: row.createdAt,
        type: "clearinghouse_transaction",
        label: `${row.transactionType}:${row.responseStatus ?? row.direction}`,
        recordId: String(row._id),
      })),
    ].sort((a, b) => a.at - b.at);

    return {
      claim,
      batches: batches.filter(Boolean),
      batchItems,
      acknowledgments,
      remittanceReports: remittanceReports.filter(Boolean),
      remittanceLines,
      transactions,
      timeline,
    };
  },
});

export const submitBatchToMockClearinghouse = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    scenarioKey: v.optional(mockScenarioKey),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const request = await createMockSubmitRequest(
      ctx,
      args.batchId,
      args.scenarioKey as MockClearinghouseScenarioKey | undefined,
    );
    const response = submit837ToMockClearinghouse(request);
    const now = Date.now();

    await ctx.db.patch(args.batchId, {
      status: "submitted",
      submittedAt: now,
      updatedAt: now,
    });
    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    for (const item of items) {
      await ctx.db.patch(item._id, { itemStatus: "submitted", updatedAt: now });
      await claimEvent(
        ctx,
        item.claimId,
        args.actorClerkUserId,
        "mock_837p_submitted",
        {
          batchId: String(args.batchId),
          scenarioKey: response.scenarioKey,
          externalTransactionId: response.externalTransactionId,
        },
      );
    }
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "837p",
      direction: "outbound",
      batchId: args.batchId,
      payloadHash: request.payloadHash,
      payloadPreview: request.payloadPreview,
      responseStatus: response.status,
      responsePreview: safeStringify(response.parsedJsonSummary),
      externalTransactionId: response.externalTransactionId,
      idempotencyKey: `mock-837p:${args.batchId}:${response.scenarioKey}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "mock_clearinghouse.batch_submitted",
      "claimBatch",
      String(args.batchId),
      {
        scenarioKey: response.scenarioKey,
        externalTransactionId: response.externalTransactionId,
      },
    );
    await recordMockClearinghouseCost(ctx, {
      workflowKey: "billing.mock_clearinghouse.submit_837p",
      batchId: args.batchId,
      outcome: response.status === "submitted" ? "success" : "failed",
    });
    return response;
  },
});

export const fetchMock999 = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    scenarioKey: v.optional(mockScenarioKey),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const request = await createMockSubmitRequest(
      ctx,
      args.batchId,
      args.scenarioKey as MockClearinghouseScenarioKey | undefined,
    );
    const response = createMock999Response(request);
    const now = Date.now();
    const ackId = await ctx.db.insert("claimAcknowledgments", {
      claimId: undefined,
      batchId: args.batchId,
      ackType: "999",
      status: response.status,
      rejectionCategory: response.rejectionCategory,
      rejectionReason: response.rejectionReason,
      payerControlNumber: undefined,
      clearinghouseTraceId: response.externalTransactionId,
      rawPayloadHash: hashX12Payload(
        response.rawX12 ?? safeStringify(response),
      ),
      payloadPreview: safeStringify(response.parsedJsonSummary),
      receivedAt: now,
      createdAt: now,
    });
    await ctx.db.patch(args.batchId, {
      status:
        response.status === "accepted" ? "file_accepted" : "file_rejected",
      updatedAt: now,
    });

    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    if (response.status === "rejected") {
      for (const item of items) {
        await ctx.db.patch(item._id, {
          itemStatus: "rejected",
          rejectionCategory: response.rejectionCategory,
          rejectionReason: response.rejectionReason,
          updatedAt: now,
        });
        await ctx.db.patch(item.claimId, {
          status: "rejected_by_clearinghouse",
          rejectedAt: now,
          rejectionReason: response.rejectionReason,
          updatedAt: now,
        });
        await escalateMockClaimReview(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          claimId: item.claimId,
          workflowKey: "billing.mock_clearinghouse.999_rejection",
          summary: "Mock 999 file rejection blocked claim delivery.",
          recommendedAction:
            "Review the synthetic 837P envelope and regenerate the batch before retrying.",
          riskClass: "billing",
          evidence: {
            batchId: String(args.batchId),
            scenarioKey: response.parsedJsonSummary.scenarioKey,
            rejectionCategory: response.rejectionCategory ?? null,
            rejectionReason: response.rejectionReason ?? null,
            syntheticOnly: true,
          },
        });
      }
    }
    for (const item of items) {
      await claimEvent(
        ctx,
        item.claimId,
        args.actorClerkUserId,
        "mock_999_received",
        {
          batchId: String(args.batchId),
          status: response.status,
          acknowledgmentId: String(ackId),
        },
      );
    }
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "999",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash: hashX12Payload(response.rawX12 ?? safeStringify(response)),
      payloadPreview: response.rawX12,
      responseStatus: response.status,
      responsePreview: safeStringify(response.parsedJsonSummary),
      externalTransactionId: response.externalTransactionId,
      idempotencyKey: `mock-999:${args.batchId}:${request.scenarioKey ?? "accept_clean"}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "mock_clearinghouse.999_received",
      "claimBatch",
      String(args.batchId),
      {
        status: response.status,
        acknowledgmentId: String(ackId),
      },
    );
    await recordMockClearinghouseCost(ctx, {
      workflowKey: "billing.mock_clearinghouse.fetch_999",
      batchId: args.batchId,
      outcome: response.status === "accepted" ? "success" : "escalated",
    });
    return response;
  },
});

export const fetchMock277CA = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    scenarioKey: v.optional(mockScenarioKey),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const request = await createMockSubmitRequest(
      ctx,
      args.batchId,
      args.scenarioKey as MockClearinghouseScenarioKey | undefined,
    );
    const response = createMock277CAResponse(request);
    const now = Date.now();
    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    const itemByClaim = new Map(
      items.map((item) => [String(item.claimId), item]),
    );
    for (const claimStatus of response.claimStatuses) {
      const item = itemByClaim.get(claimStatus.claimId);
      if (!item) continue;
      const ackId = await ctx.db.insert("claimAcknowledgments", {
        claimId: item.claimId,
        batchId: args.batchId,
        ackType: "277ca",
        status:
          claimStatus.status === "pending" ? "pending" : claimStatus.status,
        rejectionCategory: claimStatus.rejectionCategory,
        rejectionReason: claimStatus.rejectionReason,
        payerControlNumber: claimStatus.payerControlNumber,
        clearinghouseTraceId: response.externalTransactionId,
        rawPayloadHash: hashX12Payload(
          response.rawX12 ?? safeStringify(response),
        ),
        payloadPreview: safeStringify(claimStatus),
        receivedAt: now,
        createdAt: now,
      });
      if (claimStatus.status !== "pending") {
        await ctx.db.patch(item._id, {
          itemStatus:
            claimStatus.status === "accepted" ? "accepted" : "rejected",
          rejectionCategory: claimStatus.rejectionCategory,
          rejectionReason: claimStatus.rejectionReason,
          updatedAt: now,
        });
        await ctx.db.patch(item.claimId, {
          status:
            claimStatus.status === "accepted"
              ? "accepted_by_clearinghouse"
              : "rejected_by_clearinghouse",
          acceptedAt: claimStatus.status === "accepted" ? now : undefined,
          rejectedAt: claimStatus.status === "rejected" ? now : undefined,
          rejectionReason: claimStatus.rejectionReason,
          updatedAt: now,
        });
        if (claimStatus.status === "rejected") {
          await escalateMockClaimReview(ctx, {
            actorClerkUserId: args.actorClerkUserId,
            claimId: item.claimId,
            workflowKey: "billing.mock_clearinghouse.277ca_rejection",
            summary:
              "Mock 277CA rejected the synthetic claim before adjudication.",
            recommendedAction:
              "Review the rejection before repair or retry. Do not age this rejected delivery as AR.",
            riskClass: reviewRiskForCategory(claimStatus.rejectionCategory),
            evidence: {
              batchId: String(args.batchId),
              externalClaimId: claimStatus.externalClaimId,
              rejectionCategory: claimStatus.rejectionCategory ?? null,
              rejectionReason: claimStatus.rejectionReason ?? null,
              syntheticOnly: true,
            },
          });
        }
      }
      await claimEvent(
        ctx,
        item.claimId,
        args.actorClerkUserId,
        "mock_277ca_received",
        {
          batchId: String(args.batchId),
          status: claimStatus.status,
          acknowledgmentId: String(ackId),
        },
      );
    }
    await patchBatchRollup(ctx, args.batchId);
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "277ca",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash: hashX12Payload(response.rawX12 ?? safeStringify(response)),
      payloadPreview: response.rawX12,
      responseStatus: response.status,
      responsePreview: safeStringify(response.parsedJsonSummary),
      externalTransactionId: response.externalTransactionId,
      idempotencyKey: `mock-277ca:${args.batchId}:${request.scenarioKey ?? "accept_clean"}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "mock_clearinghouse.277ca_received",
      "claimBatch",
      String(args.batchId),
      {
        status: response.status,
        claimCount: response.claimStatuses.length,
      },
    );
    await recordMockClearinghouseCost(ctx, {
      workflowKey: "billing.mock_clearinghouse.fetch_277ca",
      batchId: args.batchId,
      outcome: response.status === "accepted" ? "success" : "escalated",
    });
    return response;
  },
});

function claimPatchFor835(line: Mock835Line, now: number) {
  if (line.status === "paid") {
    return { status: "paid" as const, updatedAt: now };
  }
  if (line.status === "partial") {
    return { status: "accepted_by_payer" as const, updatedAt: now };
  }
  if (line.status === "denied") {
    return {
      status: "denied" as const,
      denialCodesJson: JSON.stringify({
        carc: line.carcCodes ?? [],
        rarc: line.rarcCodes ?? [],
      }),
      denialReasonText: "Denied by mock 835 remittance.",
      denialReceivedAt: now,
      updatedAt: now,
    };
  }
  return null;
}

export const fetchMock835 = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    scenarioKey: v.optional(mockScenarioKey),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const request = await createMockSubmitRequest(
      ctx,
      args.batchId,
      args.scenarioKey as MockClearinghouseScenarioKey | undefined,
    );
    const eraRequest = await acceptedEraRequest(ctx, args.batchId, request);
    const response = createMock835Response(eraRequest);
    const now = Date.now();
    const reportId = await ctx.db.insert("remittanceReports", {
      vendor: "mock",
      mode: "mock",
      eraTraceId: response.eraTraceId,
      checkOrEftNumber: response.checkOrEftNumber,
      payerName: response.payerName,
      receivedAt: now,
      totalPaidCents: response.totalPaidCents,
      status: response.status,
      rawPayloadHash: hashX12Payload(
        response.rawX12 ?? safeStringify(response),
      ),
      payloadPreview: safeStringify(response.parsedJsonSummary),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    const items = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    const itemByClaim = new Map(
      items.map((item) => [String(item.claimId), item]),
    );
    for (const line of response.lines) {
      const item = line.claimId ? itemByClaim.get(line.claimId) : null;
      const lineId = await ctx.db.insert("remittanceLines", {
        remittanceReportId: reportId,
        claimId: item?.claimId,
        externalClaimId: line.externalClaimId,
        serviceDate: line.serviceDate,
        cpt: line.cpt,
        billedCents: line.billedCents,
        allowedCents: line.allowedCents,
        paidCents: line.paidCents,
        adjustmentCents: line.adjustmentCents,
        patientResponsibilityCents: line.patientResponsibilityCents,
        carcCodes: line.carcCodes,
        rarcCodes: line.rarcCodes,
        status: line.status,
        createdAt: now,
      });
      if (item) {
        const patch = claimPatchFor835(line, now);
        if (patch) await ctx.db.patch(item.claimId, patch);
        await ctx.db.patch(item._id, {
          itemStatus:
            line.status === "denied"
              ? "denied"
              : line.status === "paid" || line.status === "partial"
                ? "paid"
                : item.itemStatus,
          updatedAt: now,
        });
        const claim = await ctx.db.get(item.claimId);
        if (claim) {
          for (const chargeId of claim.chargeIds) {
            await ctx.db.patch(chargeId, {
              status:
                line.status === "denied"
                  ? "denied"
                  : line.status === "paid" || line.status === "partial"
                    ? "paid"
                    : (await ctx.db.get(chargeId))?.status,
              paidAt:
                line.status === "paid" || line.status === "partial"
                  ? now
                  : undefined,
              deniedAt: line.status === "denied" ? now : undefined,
              patientOwesCents: line.patientResponsibilityCents,
              updatedAt: now,
            });
          }
        }
        await claimEvent(
          ctx,
          item.claimId,
          args.actorClerkUserId,
          "mock_835_received",
          {
            batchId: String(args.batchId),
            remittanceReportId: String(reportId),
            remittanceLineId: String(lineId),
            status: line.status,
            paidCents: line.paidCents,
            patientResponsibilityCents: line.patientResponsibilityCents ?? null,
          },
        );
        if (line.status === "denied" || line.status === "partial") {
          await ctx.runMutation(createDenialFromEraLineRef, {
            actorClerkUserId: args.actorClerkUserId,
            remittanceLineId: lineId,
          });
        }
        if (line.status === "overpayment") {
          await escalateMockClaimReview(ctx, {
            actorClerkUserId: args.actorClerkUserId,
            claimId: item.claimId,
            workflowKey: "billing.mock_clearinghouse.overpayment_review",
            summary: "Mock 835 indicates overpayment/refund risk.",
            recommendedAction:
              "Review the overpayment manually. Do not auto-refund or auto-write off.",
            riskClass: "billing",
            evidence: {
              batchId: String(args.batchId),
              remittanceReportId: String(reportId),
              remittanceLineId: String(lineId),
              paidCents: line.paidCents,
              billedCents: line.billedCents,
              syntheticOnly: true,
            },
          });
        }
        if (line.status === "denied") {
          await audit(
            ctx,
            args.actorClerkUserId,
            "denial.mock_835_created",
            "claim",
            String(item.claimId),
            {
              remittanceReportId: String(reportId),
              carcCodes: line.carcCodes ?? [],
            },
          );
        }
      } else if (line.status === "unmatched") {
        await escalateMockBatchReview(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          batchId: args.batchId,
          workflowKey: "billing.mock_clearinghouse.unmatched_era_review",
          summary: "Mock 835 contains an unmatched remittance line.",
          recommendedAction:
            "Manually match the ERA line or hold it in review. Do not post it to a claim automatically.",
          evidence: {
            batchId: String(args.batchId),
            remittanceReportId: String(reportId),
            remittanceLineId: String(lineId),
            externalClaimId: line.externalClaimId,
            syntheticOnly: true,
          },
        });
      }
    }
    await patchBatchRollup(ctx, args.batchId);
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "835",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash: hashX12Payload(response.rawX12 ?? safeStringify(response)),
      payloadPreview: response.rawX12,
      responseStatus: response.status,
      responsePreview: safeStringify(response.parsedJsonSummary),
      externalTransactionId: response.externalTransactionId,
      idempotencyKey: `mock-835:${args.batchId}:${request.scenarioKey ?? "accept_clean"}`,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "mock_clearinghouse.835_received",
      "remittanceReport",
      String(reportId),
      {
        batchId: String(args.batchId),
        status: response.status,
        lineCount: response.lines.length,
      },
    );
    await recordMockClearinghouseCost(ctx, {
      workflowKey: "billing.mock_clearinghouse.fetch_835",
      batchId: args.batchId,
      outcome: response.status === "posted" ? "success" : "escalated",
    });
    return { ...response, remittanceReportId: reportId };
  },
});

export const runMockClearinghouseScenario = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("claimBatches"),
    scenarioKey: mockScenarioKey,
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const submitRequest = await createMockSubmitRequest(
      ctx,
      args.batchId,
      args.scenarioKey as MockClearinghouseScenarioKey,
    );
    const submit = submit837ToMockClearinghouse(submitRequest);
    await ctx.db.patch(args.batchId, {
      status: "submitted",
      submittedAt: Date.now(),
      updatedAt: Date.now(),
    });
    const submittedItems = await ctx.db
      .query("claimBatchItems")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    for (const item of submittedItems) {
      await ctx.db.patch(item._id, {
        itemStatus: "submitted",
        updatedAt: Date.now(),
      });
      await claimEvent(
        ctx,
        item.claimId,
        args.actorClerkUserId,
        "mock_837p_submitted",
        {
          batchId: String(args.batchId),
          scenarioKey: args.scenarioKey,
          externalTransactionId: submit.externalTransactionId,
        },
      );
    }
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "837p",
      direction: "outbound",
      batchId: args.batchId,
      payloadHash: submitRequest.payloadHash,
      payloadPreview: submitRequest.payloadPreview,
      responseStatus: submit.status,
      responsePreview: safeStringify(submit.parsedJsonSummary),
      externalTransactionId: submit.externalTransactionId,
      idempotencyKey: `run-mock-837p:${args.batchId}:${args.scenarioKey}`,
    });

    const now = Date.now();
    const ack999 = createMock999Response(submitRequest);
    await ctx.db.insert("claimAcknowledgments", {
      claimId: undefined,
      batchId: args.batchId,
      ackType: "999",
      status: ack999.status,
      rejectionCategory: ack999.rejectionCategory,
      rejectionReason: ack999.rejectionReason,
      payerControlNumber: undefined,
      clearinghouseTraceId: ack999.externalTransactionId,
      rawPayloadHash: hashX12Payload(ack999.rawX12 ?? safeStringify(ack999)),
      payloadPreview: safeStringify(ack999.parsedJsonSummary),
      receivedAt: now,
      createdAt: now,
    });
    await ctx.db.patch(args.batchId, {
      status: ack999.status === "accepted" ? "file_accepted" : "file_rejected",
      updatedAt: now,
    });
    await recordTransaction(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      transactionType: "999",
      direction: "inbound",
      batchId: args.batchId,
      payloadHash: hashX12Payload(ack999.rawX12 ?? safeStringify(ack999)),
      payloadPreview: ack999.rawX12,
      responseStatus: ack999.status,
      responsePreview: safeStringify(ack999.parsedJsonSummary),
      externalTransactionId: ack999.externalTransactionId,
      idempotencyKey: `run-mock-999:${args.batchId}:${args.scenarioKey}`,
    });
    if (ack999.status === "rejected") {
      const rejectedItems = await ctx.db
        .query("claimBatchItems")
        .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
        .collect();
      for (const item of rejectedItems) {
        await ctx.db.patch(item._id, {
          itemStatus: "rejected",
          rejectionCategory: ack999.rejectionCategory,
          rejectionReason: ack999.rejectionReason,
          updatedAt: now,
        });
        await ctx.db.patch(item.claimId, {
          status: "rejected_by_clearinghouse",
          rejectedAt: now,
          rejectionReason: ack999.rejectionReason,
          updatedAt: now,
        });
        await escalateMockClaimReview(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          claimId: item.claimId,
          workflowKey: "billing.mock_clearinghouse.999_rejection",
          summary: "Mock 999 file rejection blocked claim delivery.",
          recommendedAction:
            "Review the synthetic 837P envelope and regenerate the batch before retrying.",
          riskClass: "billing",
          evidence: {
            batchId: String(args.batchId),
            scenarioKey: args.scenarioKey,
            rejectionCategory: ack999.rejectionCategory ?? null,
            rejectionReason: ack999.rejectionReason ?? null,
            syntheticOnly: true,
          },
        });
        await claimEvent(
          ctx,
          item.claimId,
          args.actorClerkUserId,
          "mock_999_received",
          { batchId: String(args.batchId), status: ack999.status },
        );
      }
    }

    let ack277ca = null;
    let era835 = null;
    if (ack999.status === "accepted") {
      ack277ca = createMock277CAResponse(submitRequest);
      const items = await ctx.db
        .query("claimBatchItems")
        .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
        .collect();
      const itemByClaim = new Map(
        items.map((item) => [String(item.claimId), item]),
      );
      for (const claimStatus of ack277ca.claimStatuses) {
        const item = itemByClaim.get(claimStatus.claimId);
        if (!item) continue;
        await ctx.db.insert("claimAcknowledgments", {
          claimId: item.claimId,
          batchId: args.batchId,
          ackType: "277ca",
          status:
            claimStatus.status === "pending" ? "pending" : claimStatus.status,
          rejectionCategory: claimStatus.rejectionCategory,
          rejectionReason: claimStatus.rejectionReason,
          payerControlNumber: claimStatus.payerControlNumber,
          clearinghouseTraceId: ack277ca.externalTransactionId,
          rawPayloadHash: hashX12Payload(
            ack277ca.rawX12 ?? safeStringify(ack277ca),
          ),
          payloadPreview: safeStringify(claimStatus),
          receivedAt: now,
          createdAt: now,
        });
        if (claimStatus.status !== "pending") {
          await ctx.db.patch(item._id, {
            itemStatus:
              claimStatus.status === "accepted" ? "accepted" : "rejected",
            rejectionCategory: claimStatus.rejectionCategory,
            rejectionReason: claimStatus.rejectionReason,
            updatedAt: now,
          });
          await ctx.db.patch(item.claimId, {
            status:
              claimStatus.status === "accepted"
                ? "accepted_by_clearinghouse"
                : "rejected_by_clearinghouse",
            acceptedAt: claimStatus.status === "accepted" ? now : undefined,
            rejectedAt: claimStatus.status === "rejected" ? now : undefined,
            rejectionReason: claimStatus.rejectionReason,
            updatedAt: now,
          });
          if (claimStatus.status === "rejected") {
            await escalateMockClaimReview(ctx, {
              actorClerkUserId: args.actorClerkUserId,
              claimId: item.claimId,
              workflowKey: "billing.mock_clearinghouse.277ca_rejection",
              summary:
                "Mock 277CA rejected the synthetic claim before adjudication.",
              recommendedAction:
                "Review the rejection before repair or retry. Do not age this rejected delivery as AR.",
              riskClass: reviewRiskForCategory(claimStatus.rejectionCategory),
              evidence: {
                batchId: String(args.batchId),
                externalClaimId: claimStatus.externalClaimId,
                rejectionCategory: claimStatus.rejectionCategory ?? null,
                rejectionReason: claimStatus.rejectionReason ?? null,
                syntheticOnly: true,
              },
            });
          }
        }
        await claimEvent(
          ctx,
          item.claimId,
          args.actorClerkUserId,
          "mock_277ca_received",
          { batchId: String(args.batchId), status: claimStatus.status },
        );
      }
      await patchBatchRollup(ctx, args.batchId);
      await recordTransaction(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        transactionType: "277ca",
        direction: "inbound",
        batchId: args.batchId,
        payloadHash: hashX12Payload(ack277ca.rawX12 ?? safeStringify(ack277ca)),
        payloadPreview: ack277ca.rawX12,
        responseStatus: ack277ca.status,
        responsePreview: safeStringify(ack277ca.parsedJsonSummary),
        externalTransactionId: ack277ca.externalTransactionId,
        idempotencyKey: `run-mock-277ca:${args.batchId}:${args.scenarioKey}`,
      });
      if (ack277ca.status !== "pending" && ack277ca.status !== "rejected") {
        era835 = createMock835Response(
          await acceptedEraRequest(ctx, args.batchId, submitRequest),
        );
        const reportId = await ctx.db.insert("remittanceReports", {
          vendor: "mock",
          mode: "mock",
          eraTraceId: era835.eraTraceId,
          checkOrEftNumber: era835.checkOrEftNumber,
          payerName: era835.payerName,
          receivedAt: now,
          totalPaidCents: era835.totalPaidCents,
          status: era835.status,
          rawPayloadHash: hashX12Payload(
            era835.rawX12 ?? safeStringify(era835),
          ),
          payloadPreview: safeStringify(era835.parsedJsonSummary),
          createdByClerkUserId: args.actorClerkUserId,
          createdAt: now,
        });
        for (const line of era835.lines) {
          const item = line.claimId ? itemByClaim.get(line.claimId) : null;
          const lineId = await ctx.db.insert("remittanceLines", {
            remittanceReportId: reportId,
            claimId: item?.claimId,
            externalClaimId: line.externalClaimId,
            serviceDate: line.serviceDate,
            cpt: line.cpt,
            billedCents: line.billedCents,
            allowedCents: line.allowedCents,
            paidCents: line.paidCents,
            adjustmentCents: line.adjustmentCents,
            patientResponsibilityCents: line.patientResponsibilityCents,
            carcCodes: line.carcCodes,
            rarcCodes: line.rarcCodes,
            status: line.status,
            createdAt: now,
          });
          if (!item) {
            if (line.status === "unmatched") {
              await escalateMockBatchReview(ctx, {
                actorClerkUserId: args.actorClerkUserId,
                batchId: args.batchId,
                workflowKey: "billing.mock_clearinghouse.unmatched_era_review",
                summary: "Mock 835 contains an unmatched remittance line.",
                recommendedAction:
                  "Manually match the ERA line or hold it in review. Do not post it to a claim automatically.",
                evidence: {
                  batchId: String(args.batchId),
                  remittanceReportId: String(reportId),
                  remittanceLineId: String(lineId),
                  externalClaimId: line.externalClaimId,
                  syntheticOnly: true,
                },
              });
            }
            continue;
          }
          const patch = claimPatchFor835(line, now);
          if (patch) await ctx.db.patch(item.claimId, patch);
          await ctx.db.patch(item._id, {
            itemStatus:
              line.status === "denied"
                ? "denied"
                : line.status === "paid" || line.status === "partial"
                  ? "paid"
                  : item.itemStatus,
            updatedAt: now,
          });
          await claimEvent(
            ctx,
            item.claimId,
            args.actorClerkUserId,
            "mock_835_received",
            {
              batchId: String(args.batchId),
              remittanceReportId: String(reportId),
              status: line.status,
            },
          );
          if (line.status === "denied" || line.status === "partial") {
            await ctx.runMutation(createDenialFromEraLineRef, {
              actorClerkUserId: args.actorClerkUserId,
              remittanceLineId: lineId,
            });
          }
          if (line.status === "overpayment") {
            await escalateMockClaimReview(ctx, {
              actorClerkUserId: args.actorClerkUserId,
              claimId: item.claimId,
              workflowKey: "billing.mock_clearinghouse.overpayment_review",
              summary: "Mock 835 indicates overpayment/refund risk.",
              recommendedAction:
                "Review the overpayment manually. Do not auto-refund or auto-write off.",
              riskClass: "billing",
              evidence: {
                batchId: String(args.batchId),
                remittanceReportId: String(reportId),
                remittanceLineId: String(lineId),
                paidCents: line.paidCents,
                billedCents: line.billedCents,
                syntheticOnly: true,
              },
            });
          }
        }
        await patchBatchRollup(ctx, args.batchId);
        await recordTransaction(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          transactionType: "835",
          direction: "inbound",
          batchId: args.batchId,
          payloadHash: hashX12Payload(era835.rawX12 ?? safeStringify(era835)),
          payloadPreview: era835.rawX12,
          responseStatus: era835.status,
          responsePreview: safeStringify(era835.parsedJsonSummary),
          externalTransactionId: era835.externalTransactionId,
          idempotencyKey: `run-mock-835:${args.batchId}:${args.scenarioKey}`,
        });
      }
    }
    await recordMockClearinghouseCost(ctx, {
      workflowKey: "billing.mock_clearinghouse.run_scenario",
      batchId: args.batchId,
      outcome:
        ack999.status === "rejected" ||
        ack277ca?.status === "rejected" ||
        era835?.status === "review"
          ? "escalated"
          : "success",
    });
    return { submit, ack999, ack277ca, era835 };
  },
});

const seedScenarios = [
  {
    scenarioKey: "accept_clean_paid_full",
    title: "Clean claim paid in full",
    description:
      "Synthetic professional claim accepts at 999/277CA and posts full payment on 835.",
    expected999Status: "accepted",
    expected277caStatus: "accepted",
    expected835Status: "paid",
  },
  {
    scenarioKey: "reject_file_syntax_999",
    title: "999 file rejection",
    description:
      "Synthetic batch fails file-level syntax and blocks claim delivery.",
    expected999Status: "rejected",
    expected277caStatus: "pending",
    expected835Status: "review",
  },
  {
    scenarioKey: "reject_invalid_subscriber_277ca",
    title: "277CA invalid subscriber",
    description:
      "File is accepted but claim is rejected for synthetic subscriber mismatch.",
    expected999Status: "accepted",
    expected277caStatus: "rejected",
    expected835Status: "review",
  },
  {
    scenarioKey: "era_partial_patient_responsibility",
    title: "Partial ERA with patient responsibility",
    description:
      "Claim accepts and 835 leaves synthetic deductible or coinsurance responsibility.",
    expected999Status: "accepted",
    expected277caStatus: "accepted",
    expected835Status: "partial",
  },
  {
    scenarioKey: "era_denied_auth",
    title: "ERA denied for missing authorization",
    description:
      "Claim accepts but remittance denies with authorization-related CARC/RARC codes.",
    expected999Status: "accepted",
    expected277caStatus: "accepted",
    expected835Status: "denied",
  },
] as const;

export const listClearinghouseReplayScenarios = query({
  args: { actorClerkUserId: v.string(), activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db
      .query("clearinghouseReplayScenarios")
      .withIndex("by_created_at")
      .order("asc")
      .collect();
    return args.activeOnly ? rows.filter((row) => row.active) : rows;
  },
});

export const seedClearinghouseReplayScenarios = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);
    const now = Date.now();
    let created = 0;
    let updated = 0;
    for (const scenario of seedScenarios) {
      const existing = await ctx.db
        .query("clearinghouseReplayScenarios")
        .withIndex("by_scenario_key", (q) =>
          q.eq("scenarioKey", scenario.scenarioKey),
        )
        .unique();
      const row = {
        title: scenario.title,
        description: scenario.description,
        mode: "mock" as const,
        expected999Status: scenario.expected999Status,
        expected277caStatus: scenario.expected277caStatus,
        expected835Status: scenario.expected835Status,
        active: true,
        updatedAt: now,
      };
      if (existing) {
        await ctx.db.patch(existing._id, row);
        updated += 1;
      } else {
        await ctx.db.insert("clearinghouseReplayScenarios", {
          scenarioKey: scenario.scenarioKey,
          ...row,
          createdAt: now,
        });
        created += 1;
      }
    }
    await audit(
      ctx,
      args.actorClerkUserId,
      "clearinghouse_replay_scenarios.seeded",
      "clearinghouseReplayScenario",
      "seed",
      {
        created,
        updated,
      },
    );
    return { created, updated };
  },
});
