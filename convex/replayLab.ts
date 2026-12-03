import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { build837PTestPayload } from "../lib/x12/build-837p";
import { validate837PLocal } from "../lib/x12/validate-837p-local";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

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

function safeJson(value: unknown, max = 4000) {
  return JSON.stringify(value).slice(0, max);
}

function safePreview(value?: string) {
  if (!value) return undefined;
  return value
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted-ssn]")
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "[redacted-date]")
    .replace(/\bTEST-MBR-\d+\b/g, "TEST-MBR-[id]")
    .slice(0, 1500);
}

function safeText(value?: string, max = 1000) {
  if (!value) return undefined;
  return safePreview(value)?.slice(0, max);
}

function assertReplayModeAllowed() {
  const mode = (process.env.CLEARINGHOUSE_MODE ?? "mock").toLowerCase();
  const testOnly = (process.env.CLAIMS_TEST_ONLY ?? "true").toLowerCase();
  if (mode === "production" || testOnly === "false") {
    throw new ConvexError(
      "Claim Replay Lab is disabled outside mock/sandbox test-only mode.",
    );
  }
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
    metadata: safeJson(metadata, 5000),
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
    metadataJson: safeJson(metadata, 5000),
    createdAt: Date.now(),
  });
}

function scrubFindingsForCharges(
  charges: Array<{
    _id: Id<"charges">;
    cpt: string;
    icd10: string[];
    modifiers: string[];
    placeOfService?: string;
    authorizationNumber?: string;
  }>,
) {
  const findings: Array<{
    severity: "blocker" | "warning";
    code: string;
    message: string;
    chargeId: string;
  }> = [];
  for (const charge of charges) {
    if (!charge.cpt) {
      findings.push({
        severity: "blocker",
        code: "MISSING_CPT",
        message: "CPT is required before claim generation.",
        chargeId: String(charge._id),
      });
    }
    if (!charge.icd10.length) {
      findings.push({
        severity: "blocker",
        code: "MISSING_ICD10",
        message: "At least one ICD-10 diagnosis pointer is required.",
        chargeId: String(charge._id),
      });
    }
    if (!charge.modifiers.includes("95")) {
      findings.push({
        severity: "warning",
        code: "TELEHEALTH_MODIFIER_REVIEW",
        message: "Synthetic teletherapy claim is missing modifier 95.",
        chargeId: String(charge._id),
      });
    }
    if (!charge.placeOfService) {
      findings.push({
        severity: "warning",
        code: "MISSING_PLACE_OF_SERVICE",
        message: "Place of service should be present for sandbox testing.",
        chargeId: String(charge._id),
      });
    }
  }
  return findings;
}

const replayRunStatus = v.union(
  v.literal("running"),
  v.literal("passed"),
  v.literal("failed"),
  v.literal("partial"),
);

const replayRunStepStatus = v.union(
  v.literal("passed"),
  v.literal("failed"),
  v.literal("skipped"),
  v.literal("running"),
);

export const startReplayRun = mutation({
  args: {
    actorClerkUserId: v.string(),
    scenarioKey: v.string(),
    expectedBatchStatus: v.optional(v.string()),
    expectedClaimStatus: v.optional(v.string()),
    expected999Status: v.optional(v.string()),
    expected277caStatus: v.optional(v.string()),
    expected835Status: v.optional(v.string()),
    expectedHumanReview: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertReplayModeAllowed();
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const replayRunId = await ctx.db.insert("clearinghouseReplayRuns", {
      scenarioKey: args.scenarioKey,
      startedAt: now,
      completedAt: undefined,
      status: "running",
      expectedBatchStatus: safeText(args.expectedBatchStatus),
      actualBatchStatus: undefined,
      expectedClaimStatus: safeText(args.expectedClaimStatus),
      actualClaimStatus: undefined,
      expected999Status: safeText(args.expected999Status),
      actual999Status: undefined,
      expected277caStatus: safeText(args.expected277caStatus),
      actual277caStatus: undefined,
      expected835Status: safeText(args.expected835Status),
      actual835Status: undefined,
      expectedHumanReview: safeText(args.expectedHumanReview),
      actualHumanReview: undefined,
      notes: safeText(args.notes, 2000),
      createdByClerkUserId: args.actorClerkUserId,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "replay_lab.qa_run_started",
      "clearinghouseReplayRun",
      String(replayRunId),
      {
        scenarioKey: args.scenarioKey,
        syntheticOnly: true,
      },
    );
    return replayRunId;
  },
});

export const recordReplayRunStep = mutation({
  args: {
    actorClerkUserId: v.string(),
    replayRunId: v.id("clearinghouseReplayRuns"),
    stepKey: v.string(),
    stepLabel: v.string(),
    expected: v.optional(v.string()),
    actual: v.optional(v.string()),
    status: replayRunStepStatus,
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertReplayModeAllowed();
    await requireStaff(ctx, args.actorClerkUserId);
    const run = await ctx.db.get(args.replayRunId);
    if (!run) throw new ConvexError("Replay run not found.");
    if (run.status !== "running") {
      throw new ConvexError("Replay run is already completed.");
    }
    return await ctx.db.insert("clearinghouseReplayRunSteps", {
      replayRunId: args.replayRunId,
      stepKey: args.stepKey,
      stepLabel: safeText(args.stepLabel, 250) ?? args.stepKey,
      expected: safeText(args.expected, 2000),
      actual: safeText(args.actual, 2000),
      status: args.status,
      errorMessage: safeText(args.errorMessage, 2000),
      createdAt: Date.now(),
    });
  },
});

export const recordReplayAgentCostStep = mutation({
  args: {
    actorClerkUserId: v.string(),
    replayRunId: v.id("clearinghouseReplayRuns"),
    batchId: v.id("claimBatches"),
  },
  handler: async (ctx, args) => {
    assertReplayModeAllowed();
    await requireStaff(ctx, args.actorClerkUserId);
    const run = await ctx.db.get(args.replayRunId);
    if (!run) throw new ConvexError("Replay run not found.");
    if (run.status !== "running") {
      throw new ConvexError("Replay run is already completed.");
    }

    const rows = await ctx.db
      .query("agentCost")
      .withIndex("by_entity", (q) =>
        q.eq("entityType", "claimBatch").eq("entityId", String(args.batchId)),
      )
      .collect();
    const workflowSummary = rows
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((row) => `${row.workflowKey}:${row.outcome}:${row.costCents}c`)
      .join(", ");
    const status = rows.length > 0 ? "passed" : "failed";

    const stepId = await ctx.db.insert("clearinghouseReplayRunSteps", {
      replayRunId: args.replayRunId,
      stepKey: "agent_cost",
      stepLabel: "Verify agentCost ledger rows",
      expected:
        "mock clearinghouse lifecycle records zero-dollar agentCost rows for mock tool activity",
      actual:
        rows.length > 0
          ? `${rows.length} agentCost row(s): ${safeText(workflowSummary, 1800)}`
          : "0 agentCost rows found for this synthetic replay batch",
      status,
      errorMessage:
        rows.length > 0
          ? undefined
          : "No agentCost ledger row was recorded for the mock replay batch.",
      createdAt: Date.now(),
    });

    return { stepId, status, rowCount: rows.length };
  },
});

export const completeReplayRun = mutation({
  args: {
    actorClerkUserId: v.string(),
    replayRunId: v.id("clearinghouseReplayRuns"),
    status: replayRunStatus,
    actualBatchStatus: v.optional(v.string()),
    actualClaimStatus: v.optional(v.string()),
    actual999Status: v.optional(v.string()),
    actual277caStatus: v.optional(v.string()),
    actual835Status: v.optional(v.string()),
    actualHumanReview: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertReplayModeAllowed();
    await requireStaff(ctx, args.actorClerkUserId);
    const run = await ctx.db.get(args.replayRunId);
    if (!run) throw new ConvexError("Replay run not found.");
    if (args.status === "running") {
      throw new ConvexError("Use running only for newly started replay runs.");
    }
    await ctx.db.patch(args.replayRunId, {
      completedAt: Date.now(),
      status: args.status,
      actualBatchStatus: safeText(args.actualBatchStatus),
      actualClaimStatus: safeText(args.actualClaimStatus),
      actual999Status: safeText(args.actual999Status),
      actual277caStatus: safeText(args.actual277caStatus),
      actual835Status: safeText(args.actual835Status),
      actualHumanReview: safeText(args.actualHumanReview),
      notes: safeText(args.notes, 2000),
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "replay_lab.qa_run_completed",
      "clearinghouseReplayRun",
      String(args.replayRunId),
      {
        scenarioKey: run.scenarioKey,
        status: args.status,
        syntheticOnly: true,
      },
    );
    return args.replayRunId;
  },
});

export const listReplayRuns = query({
  args: {
    actorClerkUserId: v.string(),
    scenarioKey: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.min(args.limit ?? 25, 100);
    if (args.scenarioKey) {
      return await ctx.db
        .query("clearinghouseReplayRuns")
        .withIndex("by_scenario_started", (q) =>
          q.eq("scenarioKey", args.scenarioKey!),
        )
        .order("desc")
        .take(limit);
    }
    return await ctx.db
      .query("clearinghouseReplayRuns")
      .withIndex("by_started")
      .order("desc")
      .take(limit);
  },
});

export const getReplayRunDetail = query({
  args: {
    actorClerkUserId: v.string(),
    replayRunId: v.id("clearinghouseReplayRuns"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const run = await ctx.db.get(args.replayRunId);
    if (!run) throw new ConvexError("Replay run not found.");
    const steps = await ctx.db
      .query("clearinghouseReplayRunSteps")
      .withIndex("by_run", (q) => q.eq("replayRunId", args.replayRunId))
      .collect();
    return {
      run,
      steps: steps.sort((a, b) => a.createdAt - b.createdAt),
    };
  },
});

export const prepareReplayBatch = mutation({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    assertReplayModeAllowed();
    await requireStaff(ctx, args.actorClerkUserId);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (!claim.externalClaimId?.startsWith("synth-")) {
      throw new ConvexError(
        "Claim Replay Lab only supports synthetic TEST claims.",
      );
    }

    const chargeRows = await Promise.all(
      claim.chargeIds.map((chargeId) => ctx.db.get(chargeId)),
    );
    const charges = chargeRows.filter(
      (charge): charge is NonNullable<typeof charge> => charge !== null,
    );
    if (charges.length === 0) {
      throw new ConvexError("Claim has no charges to replay.");
    }

    const primaryTherapist = await ctx.db.get(charges[0]!.therapistId);
    const serviceLines = charges.map((charge) => ({
      chargeId: String(charge._id),
      serviceDateUtcMs: charge.dateOfServiceUtcMs,
      cpt: charge.cpt,
      icd10: charge.icd10,
      modifiers: charge.modifiers,
      placeOfService: charge.placeOfService ?? null,
      authNumber: charge.authorizationNumber ?? null,
      chargeAmountCents: charge.expectedReimbursementCents ?? 0,
    }));

    const built = build837PTestPayload({
      claimControlNumber: claim.externalClaimId,
      claimFrequencyCode: claim.previousClaimId ? "7" : "1",
      originalClaimControlNumber: claim.previousClaimId
        ? String(claim.previousClaimId)
        : null,
      serviceLines,
      billingProviderName: "Example Behavioral Clinic TEST",
      billingProviderNpi: primaryTherapist?.npiNumber ?? "1234567893",
      receiverName: "MOCKCLEARINGHOUSE",
    });
    const validation = validate837PLocal(built.payload);
    const scrubFindings = scrubFindingsForCharges(
      charges.map((charge) => ({
        _id: charge._id,
        cpt: charge.cpt,
        icd10: charge.icd10,
        modifiers: charge.modifiers,
        placeOfService: charge.placeOfService,
        authorizationNumber: charge.authorizationNumber,
      })),
    );

    const blockerCount = scrubFindings.filter(
      (finding) => finding.severity === "blocker",
    ).length;
    const warningCount = scrubFindings.filter(
      (finding) => finding.severity === "warning",
    ).length;
    const now = Date.now();

    await claimEvent(ctx, claim._id, args.actorClerkUserId, "replay_scrubbed", {
      blockerCount,
      warningCount,
      syntheticOnly: true,
    });

    const batchId = await ctx.db.insert("claimBatches", {
      batchControlNumber: built.controlNumbers.batchControlNumber,
      mode: "mock",
      vendor: "mock",
      status: "generated",
      generated837PayloadHash: built.payloadHash,
      generated837PayloadPreview: safePreview(built.payloadPreview),
      submittedAt: undefined,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("claimBatchItems", {
      batchId,
      claimId: claim._id,
      externalClaimId: claim.externalClaimId,
      itemStatus: "generated",
      rejectionCategory: undefined,
      rejectionReason: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("clearinghouseTransactions", {
      vendor: "mock",
      mode: "mock",
      transactionType: "837p",
      direction: "outbound",
      relatedClaimId: claim._id,
      relatedBatchId: String(batchId),
      payloadHash: built.payloadHash,
      payloadPreview: safePreview(built.payloadPreview),
      responseStatus: validation.ok ? "local_validation_passed" : "local_validation_failed",
      responsePreview: safeJson({
        validation,
        warnings: built.warnings,
        syntheticOnly: true,
      }),
      externalTransactionId: built.controlNumbers.transactionControlNumber,
      idempotencyKey: `replay-837p:${batchId}:${claim._id}`,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });

    await claimEvent(
      ctx,
      claim._id,
      args.actorClerkUserId,
      "replay_837p_generated",
      {
        batchId: String(batchId),
        payloadHash: built.payloadHash,
        localValidationOk: validation.ok,
        syntheticOnly: true,
      },
    );
    await audit(
      ctx,
      args.actorClerkUserId,
      "replay_lab.batch_prepared",
      "claimBatch",
      String(batchId),
      {
        claimId: String(claim._id),
        externalClaimId: claim.externalClaimId,
        payloadHash: built.payloadHash,
        localValidationOk: validation.ok,
        syntheticOnly: true,
      },
    );

    return {
      batchId,
      claimId: claim._id,
      externalClaimId: claim.externalClaimId,
      payloadHash: built.payloadHash,
      payloadPreview: built.payloadPreview,
      controlNumbers: built.controlNumbers,
      validation,
      scrub: {
        blockerCount,
        warningCount,
        findings: scrubFindings,
      },
      warnings: built.warnings,
    };
  },
});

export const listReplayAuditPreview = query({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.optional(v.id("claims")),
    batchId: v.optional(v.id("claimBatches")),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const auditRows = [];
    if (args.claimId) {
      auditRows.push(
        ...(await ctx.db
          .query("auditEvents")
          .withIndex("by_resource", (q) =>
            q.eq("resourceType", "claim").eq("resourceId", String(args.claimId)),
          )
          .collect()),
      );
    }
    if (args.batchId) {
      auditRows.push(
        ...(await ctx.db
          .query("auditEvents")
          .withIndex("by_resource", (q) =>
            q
              .eq("resourceType", "claimBatch")
              .eq("resourceId", String(args.batchId)),
          )
          .collect()),
      );
    }

    const actionRows = args.claimId
      ? await ctx.db
          .query("agentActions")
          .withIndex("by_entity", (q) =>
            q.eq("entityType", "claim").eq("entityId", String(args.claimId)),
          )
          .collect()
      : [];
    const costRows = args.batchId
      ? await ctx.db
          .query("agentCost")
          .withIndex("by_entity", (q) =>
            q.eq("entityType", "claimBatch").eq("entityId", String(args.batchId)),
          )
          .collect()
      : [];

    return {
      auditEvents: auditRows
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map((row) => ({
          action: row.action,
          resourceType: row.resourceType,
          resourceId: row.resourceId,
          metadata: safePreview(row.metadata),
          createdAt: row.createdAt,
        })),
      agentActions: actionRows
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map((row) => ({
          workerSlug: row.workerSlug,
          workflowKey: row.workflowKey,
          actionType: row.actionType,
          outcome: row.outcome,
          costCents: row.costCents,
          outputSummary: safePreview(row.outputSummary),
          createdAt: row.createdAt,
        })),
      agentCost: costRows
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map((row) => ({
          workerSlug: row.workerSlug,
          workflowKey: row.workflowKey,
          outcome: row.outcome,
          costCents: row.costCents,
          vendor: row.vendor,
          createdAt: row.createdAt,
        })),
    };
  },
});
