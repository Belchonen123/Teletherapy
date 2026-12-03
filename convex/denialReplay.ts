import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { createAgentEscalation } from "./agentEscalationHelpers";
import {
  agentCostOutcomeFromAction,
  insertAgentCost,
} from "./agentCostHelpers";
import {
  classifyDenialReason as classifyDenialReasonLib,
  mapReplayCategoryToClaimCategory,
  recommendDenialPath as recommendDenialPathLib,
  type DenialReplayCategory,
  type RecoveryLane,
} from "../lib/billing/denial-classifier";
import {
  buildDenialEvidencePacket,
  summarizeEvidencePacket,
  type DenialEvidenceReference,
} from "../lib/billing/denial-evidence";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

const denialCategory = v.union(
  v.literal("eligibility"),
  v.literal("authorization"),
  v.literal("coding"),
  v.literal("documentation"),
  v.literal("medical_necessity"),
  v.literal("timely_filing"),
  v.literal("COB"),
  v.literal("duplicate"),
  v.literal("other"),
);

const recoveryLane = v.union(
  v.literal("corrected_claim"),
  v.literal("retro_auth"),
  v.literal("appeal"),
  v.literal("patient_responsibility_review"),
  v.literal("writeoff_review"),
  v.literal("human_investigation"),
);

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  devRole?: AppRole,
) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const role = effectiveStaffRole(actor.role as AppRole, devRole);
  if (!isStaff(role)) throw new ConvexError("Not authorized.");
  return actor;
}

function safeJson(value: unknown, max = 12000) {
  return JSON.stringify(value).slice(0, max);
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

async function logDinaAction(
  ctx: MutationCtx,
  args: {
    actionType: string;
    outcome: "ok" | "error" | "escalated" | "skipped";
    claimId: Id<"claims">;
    outputSummary: string;
    escalationId?: Id<"agentEscalations">;
  },
) {
  const now = Date.now();
  const actionId = await ctx.db.insert("agentActions", {
    workerSlug: "dina",
    workflowKey: "denials.replay",
    actionType: args.actionType,
    toolSlug: args.actionType,
    costCents: 0,
    outcome: args.outcome,
    entityType: "claim",
    entityId: String(args.claimId),
    outputSummary: args.outputSummary.slice(0, 700),
    escalationId: args.escalationId,
    createdAt: now,
  });
  await insertAgentCost(ctx, {
    workerSlug: "dina",
    workflowKey: "denials.replay",
    entityType: "claim",
    entityId: String(args.claimId),
    actionId,
    costCents: 0,
    outcome: agentCostOutcomeFromAction(args.outcome),
    createdAt: now,
  });
}

function defaultDeadlineIso(fromMs: number) {
  const date = new Date(fromMs);
  date.setUTCDate(date.getUTCDate() + 120);
  return date.toISOString().slice(0, 10);
}

function deniedAmountForLine(line: Doc<"remittanceLines">) {
  const allowed = line.allowedCents ?? line.billedCents;
  return Math.max(0, allowed - line.paidCents);
}

async function loadClaimForLine(ctx: QueryCtx | MutationCtx, line: Doc<"remittanceLines">) {
  if (line.claimId) return await ctx.db.get(line.claimId);
  const rows = await ctx.db
    .query("claims")
    .filter((q) => q.eq(q.field("externalClaimId"), line.externalClaimId))
    .take(1);
  return rows[0] ?? null;
}

async function latestEligibilityForPatient(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("eligibilityChecks")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(1);
  return rows[0] ?? null;
}

async function buildEvidenceReferences(
  ctx: QueryCtx | MutationCtx,
  claim: Doc<"claims">,
  line?: Doc<"remittanceLines"> | null,
) {
  const references: DenialEvidenceReference[] = [
    {
      type: "claim",
      id: String(claim._id),
      label: claim.externalClaimId ?? "Claim",
      status: claim.status,
    },
  ];
  if (line) {
    references.push({
      type: "remittance_line",
      id: String(line._id),
      label: line.externalClaimId,
      status: line.status,
    });
  }

  const charges = (
    await Promise.all(claim.chargeIds.map((chargeId) => ctx.db.get(chargeId)))
  ).filter((charge): charge is Doc<"charges"> => Boolean(charge));
  const firstCharge = charges[0];
  if (firstCharge) {
    const eligibility = await latestEligibilityForPatient(ctx, firstCharge.patientId);
    if (eligibility) {
      references.push({
        type: "eligibility",
        id: String(eligibility._id),
        label: eligibility.reasonCode ?? "Eligibility snapshot",
        status: eligibility.status,
      });
    }
    const authId = firstCharge.authorizationId;
    if (authId) {
      const auth = await ctx.db.get(authId);
      if (auth) {
        references.push({
          type: "authorization",
          id: String(auth._id),
          label: firstCharge.authorizationNumber ?? "Authorization",
          status: auth.status,
        });
      }
    }
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", firstCharge.appointmentId),
      )
      .first();
    if (session) {
      const note = await ctx.db
        .query("notes")
        .withIndex("by_session", (q) => q.eq("sessionId", session._id))
        .first();
      if (note && note.status === "signed_final") {
        references.push({
          type: "signed_note",
          id: String(note._id),
          label: "Signed note",
          status: note.status,
        });
      }
    }
  }

  const [events, scrubAttempts, acknowledgments] = await Promise.all([
    ctx.db
      .query("claimEvents")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id))
      .order("desc")
      .take(12),
    ctx.db
      .query("claimRepairAttempts")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id).gte("createdAt", 0))
      .order("desc")
      .take(5),
    ctx.db
      .query("claimAcknowledgments")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id))
      .order("desc")
      .take(8),
  ]);
  references.push(
    ...events.map((event) => ({
      type: "claim_event" as const,
      id: String(event._id),
      label: event.eventType,
    })),
    ...scrubAttempts.map((attempt) => ({
      type: "scrub_attempt" as const,
      id: String(attempt._id),
      label: `${attempt.status} (${attempt.repairAttemptCount} repairs)`,
      status: attempt.status,
    })),
    ...acknowledgments.map((ack) => ({
      type: "acknowledgment" as const,
      id: String(ack._id),
      label: ack.ackType,
      status: ack.status,
    })),
  );
  return references;
}

async function assemblePacketForClaim(
  ctx: QueryCtx | MutationCtx,
  args: {
    claim: Doc<"claims">;
    line?: Doc<"remittanceLines"> | null;
    category: DenialReplayCategory;
    recoveryLane: RecoveryLane;
    humanOnlyReasons: string[];
    summary: string;
  },
) {
  const references = await buildEvidenceReferences(ctx, args.claim, args.line);
  return buildDenialEvidencePacket({
    claimId: String(args.claim._id),
    remittanceLineId: args.line ? String(args.line._id) : null,
    externalClaimId: args.line?.externalClaimId ?? args.claim.externalClaimId ?? null,
    category: args.category,
    recoveryLane: args.recoveryLane,
    carcCodes: args.line?.carcCodes ?? [],
    rarcCodes: args.line?.rarcCodes ?? [],
    references,
    humanOnlyReasons: args.humanOnlyReasons,
    summary: args.summary,
  });
}

async function createAppealDraft(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claim: Doc<"claims">;
    line?: Doc<"remittanceLines"> | null;
    category: DenialReplayCategory;
  },
) {
  const existing = await ctx.db
    .query("appeals")
    .withIndex("by_claim", (q) => q.eq("claimId", args.claim._id))
    .unique();
  if (existing) return existing._id;

  const now = Date.now();
  const appealCategory = mapReplayCategoryToClaimCategory(args.category);
  const appealId = await ctx.db.insert("appeals", {
    claimId: args.claim._id,
    payerName: args.claim.payerName,
    status: "draft",
    category:
      appealCategory === "eligibility" ||
      appealCategory === "auth" ||
      appealCategory === "coding" ||
      appealCategory === "documentation" ||
      appealCategory === "medical_necessity" ||
      appealCategory === "timely_filing" ||
      appealCategory === "other"
        ? appealCategory
        : "other",
    denialCodesJson: args.line
      ? JSON.stringify({
          carc: args.line.carcCodes ?? [],
          rarc: args.line.rarcCodes ?? [],
        })
      : args.claim.denialCodesJson,
    denialReasonText:
      args.line?.status === "partial"
        ? "Partially denied on 835 remittance line."
        : args.claim.denialReasonText ?? "Denied on 835 remittance line.",
    dateOfServiceUtcMs: args.claim.earliestDosUtcMs,
    deniedAmountCents: args.line ? deniedAmountForLine(args.line) : undefined,
    timelyFilingDeadlineIso: defaultDeadlineIso(args.claim.denialReceivedAt ?? now),
    filedAt: undefined,
    decidedAt: undefined,
    draftLetterText: undefined,
    draftModel: undefined,
    draftPromptVersion: undefined,
    draftGeneratedAt: undefined,
    lastEditedAt: undefined,
    lastEditedByClerkUserId: undefined,
    batchId: args.line ? String(args.line.remittanceReportId) : undefined,
    createdByClerkUserId: args.actorClerkUserId,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("appealEvents", {
    appealId,
    actorClerkUserId: args.actorClerkUserId,
    eventType: "denial_replay_task_created",
    metadataJson: safeJson({
      claimId: String(args.claim._id),
      remittanceLineId: args.line ? String(args.line._id) : null,
      category: args.category,
    }),
    createdAt: now,
  });
  return appealId;
}

async function createReviewEscalation(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claimId: Id<"claims">;
    summary: string;
    recommendedAction: string;
    evidencePacket: unknown;
    urgency: "routine" | "same_day" | "urgent";
  },
) {
  return await createAgentEscalation(ctx, {
    workerSlug: "dina",
    workflowKey: "denials.replay",
    entityType: "claim",
    entityId: String(args.claimId),
    riskClass: "billing",
    urgency: args.urgency,
    summary: args.summary,
    evidenceJson: safeJson(args.evidencePacket),
    recommendedAction: args.recommendedAction,
    assignedRole: "billing_staff",
    sourceAlertRef: `claims:${String(args.claimId)}:denial_replay`,
    createdAt: Date.now(),
  });
}

async function insertOutcome(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claimId: Id<"claims">;
    remittanceLineId?: Id<"remittanceLines">;
    appealId?: Id<"appeals">;
    escalationId?: Id<"agentEscalations">;
    category: DenialReplayCategory;
    recoveryLane: RecoveryLane;
    recommendationSummary: string;
    recommendedAction: string;
    humanOnlyReasons: string[];
    evidencePacket: unknown;
    status: "recommended" | "task_created" | "escalated" | "closed";
  },
) {
  const now = Date.now();
  return await ctx.db.insert("denialReplayOutcomes", {
    claimId: args.claimId,
    remittanceLineId: args.remittanceLineId,
    appealId: args.appealId,
    escalationId: args.escalationId,
    category: args.category,
    recoveryLane: args.recoveryLane,
    recommendationSummary: args.recommendationSummary.slice(0, 700),
    recommendedAction: args.recommendedAction.slice(0, 1000),
    humanOnlyReasons: args.humanOnlyReasons.map((reason) => reason.slice(0, 160)),
    evidencePacketJson: safeJson(args.evidencePacket),
    status: args.status,
    createdByClerkUserId: args.actorClerkUserId,
    createdAt: now,
    updatedAt: now,
  });
}

export const classifyDenialReason = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    carcCodes: v.optional(v.array(v.string())),
    rarcCodes: v.optional(v.array(v.string())),
    denialCodesJson: v.optional(v.string()),
    reasonText: v.optional(v.string()),
    currentCategory: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    return classifyDenialReasonLib(args);
  },
});

export const recommendDenialPath = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    category: denialCategory,
    paidCents: v.optional(v.number()),
    patientResponsibilityCents: v.optional(v.number()),
    deniedAmountCents: v.optional(v.number()),
    denialAgeDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    return recommendDenialPathLib(args);
  },
});

export const assembleDenialEvidencePacket = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    remittanceLineId: v.optional(v.id("remittanceLines")),
    category: denialCategory,
    recoveryLane,
    humanOnlyReasons: v.optional(v.array(v.string())),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    const line = args.remittanceLineId
      ? await ctx.db.get(args.remittanceLineId)
      : null;
    return await assemblePacketForClaim(ctx, {
      claim,
      line,
      category: args.category,
      recoveryLane: args.recoveryLane,
      humanOnlyReasons: args.humanOnlyReasons ?? [],
      summary: args.summary ?? "Dina denial replay evidence packet.",
    });
  },
});

export const createAppealDraftTask = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    remittanceLineId: v.optional(v.id("remittanceLines")),
    category: denialCategory,
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    const line = args.remittanceLineId
      ? await ctx.db.get(args.remittanceLineId)
      : null;
    const appealId = await createAppealDraft(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claim,
      line,
      category: args.category,
    });
    await audit(ctx, args.actorClerkUserId, "denial_replay.appeal_task_created", "appeal", String(appealId), {
      claimId: String(claim._id),
      remittanceLineId: line ? String(line._id) : null,
      category: args.category,
    });
    return { appealId };
  },
});

export const createCorrectedClaimTask = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    remittanceLineId: v.optional(v.id("remittanceLines")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    const escalationId = await createReviewEscalation(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claimId: claim._id,
      summary: "Corrected claim requires billing approval",
      recommendedAction:
        "Review CPT, modifiers, POS, diagnosis pointers, and original claim control number. Do not submit until approved.",
      urgency: "same_day",
      evidencePacket: {
        claimId: String(claim._id),
        remittanceLineId: args.remittanceLineId ? String(args.remittanceLineId) : null,
        reason: args.reason ?? "Coding denial replay",
      },
    });
    await ctx.db.patch(claim._id, { escalationId, updatedAt: Date.now() });
    await audit(ctx, args.actorClerkUserId, "denial_replay.corrected_claim_task_created", "claim", String(claim._id), {
      escalationId: String(escalationId),
    });
    return { escalationId };
  },
});

export const trackAppealDeadline = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    appealId: v.id("appeals"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const appeal = await ctx.db.get(args.appealId);
    if (!appeal) throw new ConvexError("Appeal not found.");
    const deadlineMs = appeal.timelyFilingDeadlineIso
      ? Date.parse(`${appeal.timelyFilingDeadlineIso}T00:00:00Z`)
      : Number.NaN;
    const daysRemaining = Number.isNaN(deadlineMs)
      ? null
      : Math.ceil((deadlineMs - Date.now()) / (24 * 60 * 60 * 1000));
    let escalationId: Id<"agentEscalations"> | null = null;
    if (daysRemaining !== null && daysRemaining <= 14 && appeal.status === "draft") {
      escalationId = await createReviewEscalation(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        claimId: appeal.claimId,
        summary: "Appeal deadline is approaching",
        recommendedAction:
          "Human billing staff must decide whether to file, revise, or cancel this appeal before the payer deadline.",
        urgency: daysRemaining <= 3 ? "urgent" : "same_day",
        evidencePacket: {
          appealId: String(appeal._id),
          claimId: String(appeal.claimId),
          timelyFilingDeadlineIso: appeal.timelyFilingDeadlineIso,
          daysRemaining,
        },
      });
    }
    await audit(ctx, args.actorClerkUserId, "denial_replay.appeal_deadline_tracked", "appeal", String(appeal._id), {
      daysRemaining,
      escalationId: escalationId ? String(escalationId) : null,
    });
    return { daysRemaining, escalationId };
  },
});

export const recordDenialReplayOutcome = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    remittanceLineId: v.optional(v.id("remittanceLines")),
    appealId: v.optional(v.id("appeals")),
    escalationId: v.optional(v.id("agentEscalations")),
    category: denialCategory,
    recoveryLane,
    recommendationSummary: v.string(),
    recommendedAction: v.string(),
    humanOnlyReasons: v.array(v.string()),
    evidencePacketJson: v.string(),
    status: v.optional(
      v.union(
        v.literal("recommended"),
        v.literal("task_created"),
        v.literal("escalated"),
        v.literal("closed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const outcomeId = await insertOutcome(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claimId: args.claimId,
      remittanceLineId: args.remittanceLineId,
      appealId: args.appealId,
      escalationId: args.escalationId,
      category: args.category,
      recoveryLane: args.recoveryLane,
      recommendationSummary: args.recommendationSummary,
      recommendedAction: args.recommendedAction,
      humanOnlyReasons: args.humanOnlyReasons,
      evidencePacket: JSON.parse(args.evidencePacketJson),
      status: args.status ?? "recommended",
    });
    return { outcomeId };
  },
});

export const createDenialFromEraLine = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    remittanceLineId: v.id("remittanceLines"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const line = await ctx.db.get(args.remittanceLineId);
    if (!line) throw new ConvexError("Remittance line not found.");
    if (
      line.status !== "denied" &&
      line.status !== "partial" &&
      line.status !== "cob" &&
      line.status !== "review"
    ) {
      throw new ConvexError("Only denied, partially denied, COB, or review remittance lines create Dina work items.");
    }
    const claim = await loadClaimForLine(ctx, line);
    if (!claim) throw new ConvexError("No claim matched to remittance line.");

    const classification = classifyDenialReasonLib({
      carcCodes: line.carcCodes,
      rarcCodes: line.rarcCodes,
      reasonText: line.status === "partial" ? "Partial denial or patient responsibility" : undefined,
      currentCategory: claim.denialCategory,
    });
    const recommendation = recommendDenialPathLib({
      category: classification.category,
      paidCents: line.paidCents,
      patientResponsibilityCents: line.patientResponsibilityCents,
      deniedAmountCents: deniedAmountForLine(line),
      denialAgeDays: claim.denialReceivedAt
        ? Math.floor((Date.now() - claim.denialReceivedAt) / (24 * 60 * 60 * 1000))
        : 0,
    });
    const packet = await assemblePacketForClaim(ctx, {
      claim,
      line,
      category: classification.category,
      recoveryLane: recommendation.lane,
      humanOnlyReasons: recommendation.humanOnlyReasons,
      summary: recommendation.summary,
    });

    let appealId: Id<"appeals"> | undefined;
    const escalationId = await createReviewEscalation(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claimId: claim._id,
      summary: recommendation.summary,
      recommendedAction: recommendation.recommendedAction,
      urgency: recommendation.urgency,
      evidencePacket: packet,
    });
    if (
      recommendation.lane === "appeal" ||
      recommendation.lane === "retro_auth"
    ) {
      appealId = await createAppealDraft(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        claim,
        line,
        category: classification.category,
      });
    }

    const claimCategory = mapReplayCategoryToClaimCategory(classification.category);
    await ctx.db.patch(claim._id, {
      status: line.status === "denied" ? "denied" : claim.status,
      denialCategory:
        claimCategory === "eligibility" ||
        claimCategory === "auth" ||
        claimCategory === "coding" ||
        claimCategory === "documentation" ||
        claimCategory === "medical_necessity" ||
        claimCategory === "timely_filing" ||
        claimCategory === "other"
          ? claimCategory
          : claim.denialCategory,
      denialCodesJson: JSON.stringify({
        carc: line.carcCodes ?? [],
        rarc: line.rarcCodes ?? [],
      }),
      denialReasonText: recommendation.summary,
      denialReceivedAt: claim.denialReceivedAt ?? Date.now(),
      escalationId,
      updatedAt: Date.now(),
    });

    const outcomeId = await insertOutcome(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claimId: claim._id,
      remittanceLineId: line._id,
      appealId,
      escalationId,
      category: classification.category,
      recoveryLane: recommendation.lane,
      recommendationSummary: recommendation.summary,
      recommendedAction: recommendation.recommendedAction,
      humanOnlyReasons: recommendation.humanOnlyReasons,
      evidencePacket: packet,
      status: "escalated",
    });
    await claimEvent(ctx, claim._id, args.actorClerkUserId, "dina_denial_replay_created", {
      outcomeId: String(outcomeId),
      remittanceLineId: String(line._id),
      category: classification.category,
      recoveryLane: recommendation.lane,
      appealId: appealId ? String(appealId) : null,
      escalationId: String(escalationId),
    });
    await audit(ctx, args.actorClerkUserId, "denial_replay.created_from_era_line", "claim", String(claim._id), {
      remittanceLineId: String(line._id),
      outcomeId: String(outcomeId),
      category: classification.category,
      recoveryLane: recommendation.lane,
      evidenceSummary: summarizeEvidencePacket(packet),
    });
    await logDinaAction(ctx, {
      actionType: "create_denial_from_era_line",
      outcome: "escalated",
      claimId: claim._id,
      escalationId,
      outputSummary: `${classification.category}: ${recommendation.lane}`,
    });
    await ctx.db.insert("memoryEpisodic", {
      entityType: "claim",
      entityId: String(claim._id),
      workerSlug: "dina",
      workflowKey: "denials.replay",
      eventType: "procedural_proposal",
      summary: `Review ${classification.category} denials for ${claim.payerName ?? "unknown payer"} using ${recommendation.lane}.`,
      sourceRefsJson: safeJson({
        denialReplayOutcomeId: String(outcomeId),
        remittanceLineId: String(line._id),
        claimId: String(claim._id),
      }),
      occurredAt: Date.now(),
      createdAt: Date.now(),
    });

    return {
      outcomeId,
      claimId: claim._id,
      appealId: appealId ?? null,
      escalationId,
      classification,
      recommendation,
      evidencePacket: packet,
    };
  },
});

export const getLatestForClaim = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId, args.devRole);
    const rows = await ctx.db
      .query("denialReplayOutcomes")
      .withIndex("by_claim", (q) => q.eq("claimId", args.claimId).gte("createdAt", 0))
      .order("desc")
      .take(1);
    const row = rows[0] ?? null;
    if (!row) return null;
    return {
      ...row,
      evidencePacket: JSON.parse(row.evidencePacketJson),
    };
  },
});
