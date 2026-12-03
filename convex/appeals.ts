import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api, internal } from "./_generated/api";
import { legacyAnthropicText } from "../lib/anthropic";
import { closeAgentEscalation } from "./agentEscalationHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  appealId: Id<"appeals">,
  eventType: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("appealEvents", {
    appealId,
    actorClerkUserId: actorId,
    eventType,
    metadataJson: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
  await ctx.db.insert("auditEvents", {
    actorId,
    action: `appeal.${eventType}`,
    resourceType: "appeal",
    resourceId: String(appealId),
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function defaultDeadlineIso(deniedAtMs: number) {
  const d = new Date(deniedAtMs);
  d.setUTCDate(d.getUTCDate() + 120); // placeholder timely filing window
  return d.toISOString().slice(0, 10);
}

export const upsertForDeniedClaim = mutation({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (claim.status !== "denied" && claim.status !== "rejected_by_payer") {
      throw new ConvexError("Only denied claims can be appealed.");
    }

    const existing = await ctx.db
      .query("appeals")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id))
      .unique();

    const now = Date.now();
    if (existing) {
      if (args.batchId) {
        await ctx.db.patch(existing._id, {
          batchId: args.batchId,
          updatedAt: now,
        });
      }
      await closeAgentEscalation(ctx, {
        escalationId: claim.escalationId,
        actorClerkUserId: args.actorClerkUserId,
        resolutionNote: "Appeal work item exists for denied claim.",
        closedAt: now,
      });
      return { appealId: existing._id };
    }

    const appealId = await ctx.db.insert("appeals", {
      claimId: claim._id,
      payerName: claim.payerName,
      status: "draft",
      category: claim.denialCategory,
      denialCodesJson: claim.denialCodesJson,
      denialReasonText: claim.denialReasonText,
      dateOfServiceUtcMs: claim.earliestDosUtcMs,
      deniedAmountCents: undefined,
      timelyFilingDeadlineIso: defaultDeadlineIso(
        claim.denialReceivedAt ?? claim.updatedAt,
      ),
      filedAt: undefined,
      decidedAt: undefined,
      draftLetterText: undefined,
      draftModel: undefined,
      draftPromptVersion: undefined,
      draftGeneratedAt: undefined,
      lastEditedAt: undefined,
      lastEditedByClerkUserId: undefined,
      batchId: args.batchId,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, appealId, "created", {
      claimId: claim._id,
    });
    await closeAgentEscalation(ctx, {
      escalationId: claim.escalationId,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: "Appeal draft created for denied claim.",
      closedAt: now,
    });
    return { appealId };
  },
});

export const updateAppeal = mutation({
  args: {
    actorClerkUserId: v.string(),
    appealId: v.id("appeals"),
    status: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("filed"),
        v.literal("awaiting_response"),
        v.literal("won"),
        v.literal("lost"),
        v.literal("partial"),
        v.literal("cancelled"),
      ),
    ),
    draftLetterText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const appeal = await ctx.db.get(args.appealId);
    if (!appeal) throw new ConvexError("Appeal not found.");

    const now = Date.now();
    const patch: Record<string, unknown> = { updatedAt: now };
    if (args.draftLetterText !== undefined) {
      patch.draftLetterText = args.draftLetterText.slice(0, 20000);
      patch.lastEditedAt = now;
      patch.lastEditedByClerkUserId = args.actorClerkUserId;
    }
    if (args.status) {
      patch.status = args.status;
      if (args.status === "filed") patch.filedAt = appeal.filedAt ?? now;
      if (
        args.status === "won" ||
        args.status === "lost" ||
        args.status === "partial"
      ) {
        patch.decidedAt = appeal.decidedAt ?? now;
      }
    }

    await ctx.db.patch(appeal._id, patch);
    await audit(ctx, args.actorClerkUserId, appeal._id, "updated", {
      status: args.status ?? null,
    });
  },
});

export const listForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("filed"),
        v.literal("awaiting_response"),
        v.literal("won"),
        v.literal("lost"),
        v.literal("partial"),
        v.literal("cancelled"),
      ),
    ),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const rows = args.status
      ? await ctx.db
          .query("appeals")
          .withIndex("by_status", (q) =>
            q.eq("status", args.status!).gte("updatedAt", 0),
          )
          .order("desc")
          .take(limit)
      : await ctx.db
          .query("appeals")
          .withIndex("by_status", (q) =>
            q.eq("status", "draft").gte("updatedAt", 0),
          )
          .order("desc")
          .take(limit);

    return await Promise.all(
      rows.map(async (appeal) => {
        const claim = await ctx.db.get(appeal.claimId);
        const firstChargeId = claim?.chargeIds[0] ?? null;
        const firstCharge = firstChargeId ? await ctx.db.get(firstChargeId) : null;
        const patient = firstCharge ? await ctx.db.get(firstCharge.patientId) : null;

        return {
          ...appeal,
          claimStatus: claim?.status ?? null,
          externalClaimId: claim?.externalClaimId ?? null,
          patientId: firstCharge?.patientId ?? null,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          chargeCount: claim?.chargeIds.length ?? 0,
          earliestDosUtcMs: claim?.earliestDosUtcMs ?? appeal.dateOfServiceUtcMs ?? null,
        };
      }),
    );
  },
});

export const generateAppealDraft = action({
  args: { actorClerkUserId: v.string(), appealId: v.id("appeals") },
  handler: async (ctx, args) => {
    // This is AI-assisted and may include PHI in a future iteration.
    // For now, we keep it gated behind BAA confirmation and generate a conservative non-PHI draft when disabled.
    const aiEnabled = process.env.AI_APPEALS_ENABLED === "true";
    const allowPhi =
      aiEnabled && process.env.ANTHROPIC_BAA_CONFIRMED === "true";
    const model =
      process.env.ANTHROPIC_NOTES_MODEL ?? "claude-3-5-sonnet-latest";

    const appeal = await ctx.runQuery(api.appeals._getInternal, {
      appealId: args.appealId,
    });
    if (!appeal) throw new Error("Appeal not found.");
    const claim = await ctx.runQuery(api.appeals._getClaimInternal, {
      claimId: appeal.claimId,
    });
    if (!claim) throw new Error("Claim not found.");

    const baseLetter = [
      "RE: Appeal of Denied Claim",
      "",
      `Payer: ${claim.payerName ?? "Unknown"}`,
      `Claim ID: ${claim.externalClaimId ?? String(claim._id)}`,
      `Date of Service: ${new Date(claim.earliestDosUtcMs).toISOString().slice(0, 10)}`,
      "",
      "To Whom It May Concern,",
      "",
      "We are writing to formally appeal the denial of the above referenced claim.",
      "Please review the denial reason(s) and reconsider for payment based on applicable policy and documentation.",
      "",
      "Denial details (as received):",
      `- Category: ${claim.denialCategory ?? "other"}`,
      `- Reason: ${claim.denialReasonText ?? "Denied"}`,
      "",
      "Requested action:",
      "- Reprocess and adjudicate the claim for payment, or provide detailed rationale and any missing requirements.",
      "",
      "Sincerely,",
      "Billing Team",
    ].join("\n");

    let draft = baseLetter;

    if (allowPhi && process.env.ANTHROPIC_API_KEY) {
      // Keep PHI out until we explicitly thread clinical record context with appropriate safeguards.
      // This currently only improves tone/structure using non-PHI data.
      const prompt = [
        "You are drafting a professional payer appeal letter for a denied behavioral health claim.",
        "Use only the provided denial metadata; do not invent clinical facts, diagnoses, or medications.",
        "Output plain text only.",
        "",
        "Denial metadata:",
        `Payer: ${claim.payerName ?? "Unknown"}`,
        `Category: ${claim.denialCategory ?? "other"}`,
        `Reason: ${claim.denialReasonText ?? "Denied"}`,
        `DOS: ${new Date(claim.earliestDosUtcMs).toISOString().slice(0, 10)}`,
      ].join("\n");

      try {
        const text = await legacyAnthropicText({
          workerSlug: "dina",
          workflowKey: "denials.draft_appeal",
          promptKey: "legacy.denials.draft_appeal.v1",
          promptVersion: "appeal_draft_v1",
          model,
          systemPrompt:
            "You draft professional payer appeal letters. Output plain text only.",
          userContent: prompt,
          maxTokens: 700,
          temperature: 0.2,
          entityType: "appeal",
          entityId: String(args.appealId),
          logAction: async (input) =>
            await ctx.runMutation(internal.agentActions.logAction, input),
        });
        if (text.trim().length > 0) {
          draft = text.trim();
        }
      } catch {
        // Fallback to baseLetter.
      }
    }

    await ctx.runMutation(api.appeals._saveDraftInternal, {
      actorClerkUserId: args.actorClerkUserId,
      appealId: appeal._id,
      draft,
      model: allowPhi ? model : "template",
      promptVersion: "appeal_draft_v1",
    });

    return { ok: true };
  },
});

export const _getInternal = query({
  args: { appealId: v.id("appeals") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.appealId);
  },
});

export const _getByClaimForStaff = query({
  args: { actorClerkUserId: v.string(), claimId: v.id("claims") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const row = await ctx.db
      .query("appeals")
      .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
      .unique();
    return row ?? null;
  },
});

export const _getClaimInternal = query({
  args: { claimId: v.id("claims") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.claimId);
  },
});

export const _saveDraftInternal = mutation({
  args: {
    actorClerkUserId: v.string(),
    appealId: v.id("appeals"),
    draft: v.string(),
    model: v.string(),
    promptVersion: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.appealId, {
      draftLetterText: args.draft.slice(0, 20000),
      draftModel: args.model.slice(0, 80),
      draftPromptVersion: args.promptVersion.slice(0, 80),
      draftGeneratedAt: now,
      updatedAt: now,
    });
    await audit(ctx, args.actorClerkUserId, args.appealId, "draft_generated", {
      model: args.model,
      promptVersion: args.promptVersion,
    });
  },
});
