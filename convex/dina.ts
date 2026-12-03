import { ConvexError, v } from "convex/values";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  agentCostOutcomeFromAction,
  insertAgentCost,
} from "./agentCostHelpers";
import {
  classifyDenial,
  proceduralLearningDraft,
  recoveryRecommendation,
  type DenialCategory,
} from "../lib/agents/denial-worker";
import {
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
} from "../lib/anthropic/billing/denial-classifier";

// Dina keeps denial/appeal writes in Convex for atomic billing state changes.
// Shared runner alignment is handled by typed denial tools plus consistent
// agentActions/agentCost mirroring until this module is fully runner-native.
type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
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

async function requireStaffActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  devRole?: AppRole,
) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const effectiveRole = effectiveStaffRole(actor.role as AppRole, devRole);
  if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");
  return { actor, effectiveRole };
}

async function logAgentAction(
  ctx: MutationCtx,
  input: {
    actionType: string;
    toolSlug?: string;
    outcome: "ok" | "error" | "escalated" | "skipped";
    entityType?: string;
    entityId?: string;
    outputSummary?: string;
    errorMessage?: string;
    escalationId?: Id<"agentEscalations">;
  },
) {
  const now = Date.now();
  const actionId = await ctx.db.insert("agentActions", {
    workerSlug: "dina",
    workflowKey: "denials.recovery",
    promptKey: PROMPT_KEY,
    promptVersion: PROMPT_VERSION,
    model: PROMPT_MODEL,
    costCents: 0,
    ...input,
    createdAt: now,
  });
  await insertAgentCost(ctx, {
    workerSlug: "dina",
    workflowKey: "denials.recovery",
    entityType: input.entityType,
    entityId: input.entityId,
    model: PROMPT_MODEL,
    actionId,
    costCents: 0,
    outcome: agentCostOutcomeFromAction(input.outcome),
    createdAt: now,
  });
  return actionId;
}

async function createBillingEscalation(
  ctx: MutationCtx,
  args: {
    entityType: string;
    entityId: string;
    summary: string;
    evidence: Record<string, unknown>;
    recommendedAction: string;
    urgency?: "routine" | "same_day" | "urgent";
  },
) {
  const now = Date.now();
  return await ctx.db.insert("agentEscalations", {
    workerSlug: "dina",
    workflowKey: "denials.recovery",
    entityType: args.entityType,
    entityId: args.entityId,
    riskClass: "billing",
    urgency: args.urgency ?? "routine",
    summary: args.summary.slice(0, 500),
    evidenceJson: JSON.stringify(args.evidence).slice(0, 12000),
    recommendedAction: args.recommendedAction.slice(0, 700),
    status: "open",
    assignedRole: "billing_staff",
    createdAt: now,
    updatedAt: now,
  });
}

async function claimOutstandingCents(ctx: QueryCtx | MutationCtx, claim: { chargeIds: Id<"charges">[] }) {
  let expected = 0;
  let paid = 0;
  let writeOff = 0;
  for (const chargeId of claim.chargeIds) {
    const charge = await ctx.db.get(chargeId);
    if (!charge) continue;
    expected += charge.expectedReimbursementCents ?? 0;
    paid += charge.patientPaidCents ?? 0;
    writeOff += charge.patientWriteOffCents ?? 0;
  }
  return Math.max(0, expected - paid - writeOff);
}

async function evidencePacket(ctx: QueryCtx | MutationCtx, claim: Doc<"claims">) {
  const charges = await Promise.all(claim.chargeIds.map(async (id) => await ctx.db.get(id)));
  const firstCharge = charges.find(Boolean);
  const appointment = firstCharge ? await ctx.db.get(firstCharge.appointmentId) : null;
  const session = firstCharge
    ? await ctx.db
        .query("sessions")
        .withIndex("by_appointment", (q) => q.eq("appointmentId", firstCharge.appointmentId))
        .first()
    : null;
  const note = session
    ? await ctx.db.query("notes").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first()
    : null;
  const authorization = firstCharge?.authorizationId
    ? await ctx.db.get(firstCharge.authorizationId)
    : null;

  return {
    claimId: String(claim._id),
    payerName: claim.payerName ?? null,
    externalClaimId: claim.externalClaimId ?? null,
    denialCategory: claim.denialCategory ?? null,
    denialReasonText: claim.denialReasonText ?? null,
    denialCodesJson: claim.denialCodesJson ?? null,
    chargeIds: claim.chargeIds.map(String),
    cptCodes: charges.filter(Boolean).map((charge) => charge!.cpt),
    icd10Codes: Array.from(
      new Set(charges.filter(Boolean).flatMap((charge) => charge!.icd10 ?? [])),
    ),
    dateOfServiceUtcMs: claim.earliestDosUtcMs,
    appointmentId: appointment ? String(appointment._id) : null,
    appointmentStatus: appointment?.status ?? null,
    appointmentModality: appointment?.modality ?? null,
    sessionId: session ? String(session._id) : null,
    sessionStatus: session?.status ?? null,
    noteId: note ? String(note._id) : null,
    noteStatus: note?.status ?? null,
    authorizationId: authorization ? String(authorization._id) : null,
    authorizationStatus: authorization?.status ?? null,
    authorizationNumber:
      firstCharge?.authorizationNumber ?? appointment?.authorizationNumber ?? null,
  };
}

export const reviewDeniedClaim = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    createAppeal: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<unknown> => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (claim.status !== "denied" && claim.status !== "rejected_by_payer") {
      throw new ConvexError("Only denied or payer-rejected claims can be reviewed.");
    }

    const denialAgeDays = Math.max(
      0,
      Math.floor(
        (Date.now() - (claim.denialReceivedAt ?? claim.updatedAt)) /
          (24 * 60 * 60 * 1000),
      ),
    );
    const outstandingCents = await claimOutstandingCents(ctx, claim);
    const classification = classifyDenial({
      category: claim.denialCategory as DenialCategory | undefined,
      reasonText: claim.denialReasonText,
      denialCodesJson: claim.denialCodesJson,
    });
    const recovery = recoveryRecommendation({
      category: classification.category,
      denialAgeDays,
      outstandingCents,
    });
    const packet = await evidencePacket(ctx, claim);
    const learningDraft = proceduralLearningDraft({
      payerName: claim.payerName,
      category: classification.category,
      recoveryPath: recovery.path,
    });

    let appealId: Id<"appeals"> | undefined;
    if (args.createAppeal ?? true) {
      const result = (await ctx.runMutation(api.appeals.upsertForDeniedClaim, {
        actorClerkUserId: args.actorClerkUserId,
        claimId: claim._id,
      })) as { appealId: Id<"appeals"> };
      appealId = result.appealId;
    }

    let escalationId: Id<"agentEscalations"> | undefined;
    if (recovery.shouldEscalate) {
      escalationId = await createBillingEscalation(ctx, {
        entityType: "claim",
        entityId: String(claim._id),
        summary: recovery.summary,
        evidence: {
          classification,
          recovery,
          evidencePacket: packet,
          appealId: appealId ? String(appealId) : null,
          proceduralLearningDraft: learningDraft,
        },
        recommendedAction: recovery.recommendedAction,
        urgency: recovery.urgency,
      });
      await ctx.db.patch(claim._id, {
        escalationId,
        denialCategory: classification.category,
        updatedAt: Date.now(),
      });
    } else if (claim.denialCategory !== classification.category) {
      await ctx.db.patch(claim._id, {
        denialCategory: classification.category,
        updatedAt: Date.now(),
      });
    }

    await logAgentAction(ctx, {
      actionType: "recommend_recovery",
      toolSlug: "recommend_recovery_path",
      outcome: escalationId ? "escalated" : "ok",
      entityType: "claim",
      entityId: String(claim._id),
      escalationId,
      outputSummary: `${classification.category}: ${recovery.path.replaceAll("_", " ")}`,
    });

    return {
      claimId: claim._id,
      appealId: appealId ?? null,
      escalationId: escalationId ?? null,
      classification,
      recovery,
      evidencePacket: packet,
      proceduralLearningDraft: learningDraft,
    };
  },
});

export const reviewAgingAr = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
    minDaysInAr: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<unknown> => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const rows = (await ctx.runQuery(api.ar.listOpenClaimDetails, {
      actorClerkUserId: args.actorClerkUserId,
      devRole: args.devRole,
      limit: args.limit ?? 25,
    })) as Array<{
      claimId: Id<"claims">;
      payerName?: string | null;
      patientId?: Id<"patients"> | null;
      daysInAr: number;
      status?: string;
      outstandingCents?: number;
    }>;
    const minDaysInAr = Math.max(1, Math.floor(args.minDaysInAr ?? 60));
    const aging = rows.filter((row) => row.daysInAr >= minDaysInAr);

    for (const row of aging.slice(0, 10)) {
      const escalationId = await createBillingEscalation(ctx, {
        entityType: "claim",
        entityId: String(row.claimId),
        summary: `A/R claim is ${row.daysInAr} days old`,
        evidence: {
          claimId: String(row.claimId),
          payerName: row.payerName,
          daysInAr: row.daysInAr,
          outstandingCents: row.outstandingCents,
          patientId: row.patientId ? String(row.patientId) : null,
        },
        recommendedAction:
          "Review payer status, eligibility, claim acceptance, and payment posting before timely filing risk increases.",
        urgency: row.daysInAr >= 90 ? "same_day" : "routine",
      });
      await logAgentAction(ctx, {
        actionType: "ar_recovery_review",
        toolSlug: "recommend_recovery_path",
        outcome: "escalated",
        entityType: "claim",
        entityId: String(row.claimId),
        escalationId,
        outputSummary: `A/R follow-up recommended for ${row.daysInAr} day claim.`,
      });
    }

    if (aging.length === 0) {
      await logAgentAction(ctx, {
        actionType: "ar_recovery_review",
        toolSlug: "recommend_recovery_path",
        outcome: "skipped",
        entityType: "claimBatch",
        entityId: "aging_ar",
        outputSummary: `No claims at or above ${minDaysInAr} days in A/R.`,
      });
    }

    return { reviewed: rows.length, escalated: Math.min(aging.length, 10), minDaysInAr };
  },
});

export const listRecentDinaActivity = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const limit = Math.max(1, Math.min(30, Math.floor(args.limit ?? 12)));
    const [actions, denials, appeals] = await Promise.all([
      ctx.db
        .query("agentActions")
        .withIndex("by_worker_created", (q) =>
          q.eq("workerSlug", "dina").gte("createdAt", 0),
        )
        .order("desc")
        .take(limit),
      ctx.db
        .query("claims")
        .withIndex("by_status", (q) =>
          q.eq("status", "denied").gte("updatedAt", 0),
        )
        .order("desc")
        .take(limit),
      ctx.db
        .query("appeals")
        .withIndex("by_status", (q) =>
          q.eq("status", "draft").gte("updatedAt", 0),
        )
        .order("desc")
        .take(limit),
    ]);
    return { actions, denials, appeals };
  },
});
