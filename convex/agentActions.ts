import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  agentCostOutcomeFromAction,
  insertAgentCost,
} from "./agentCostHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

type AnthropicPricing = {
  inputCentsPerM: number;
  outputCentsPerM: number;
  cachedInputCentsPerM: number;
};

const PRICING: Record<string, AnthropicPricing> = {
  "claude-sonnet-4-5": {
    inputCentsPerM: 300,
    outputCentsPerM: 1500,
    cachedInputCentsPerM: 30,
  },
  "claude-haiku-4-5": {
    inputCentsPerM: 80,
    outputCentsPerM: 400,
    cachedInputCentsPerM: 8,
  },
};

const actionOutcome = v.union(
  v.literal("ok"),
  v.literal("error"),
  v.literal("escalated"),
  v.literal("skipped"),
);

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaffIfProvided(
  ctx: QueryCtx,
  actorClerkUserId?: string,
) {
  if (!actorClerkUserId) return;

  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
}

function cleanLimit(limit?: number) {
  return Math.max(1, Math.min(100, Math.floor(limit ?? 25)));
}

function estimateCostCents(args: {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}) {
  if (!args.model) return 0;

  const p = PRICING[args.model];
  if (!p) return 0;

  const cents =
    ((args.inputTokens ?? 0) * p.inputCentsPerM +
      (args.outputTokens ?? 0) * p.outputCentsPerM +
      (args.cachedInputTokens ?? 0) * p.cachedInputCentsPerM) /
    1_000_000;

  return Math.ceil(cents);
}

export const logAction = internalMutation({
  args: {
    workerSlug: v.string(),
    workflowKey: v.string(),
    actionType: v.string(),
    toolSlug: v.optional(v.string()),
    promptKey: v.optional(v.string()),
    promptVersion: v.optional(v.string()),
    model: v.optional(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    cachedInputTokens: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    costCents: v.optional(v.number()),
    confidence: v.optional(v.number()),
    outcome: actionOutcome,
    errorMessage: v.optional(v.string()),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    inputHash: v.optional(v.string()),
    outputHash: v.optional(v.string()),
    outputSummary: v.optional(v.string()),
    escalationId: v.optional(v.id("agentEscalations")),
    humanReviewClerkUserId: v.optional(v.string()),
    createdAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Id<"agentActions">> => {
    const actionType = args.actionType.trim();
    const isModelCall = actionType === "model_call";
    const costCents = isModelCall
      ? (args.costCents ??
        estimateCostCents({
          model: args.model,
          inputTokens: args.inputTokens,
          outputTokens: args.outputTokens,
          cachedInputTokens: args.cachedInputTokens,
        }))
      : 0;

    const createdAt = args.createdAt ?? Date.now();
    const actionId = await ctx.db.insert("agentActions", {
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      actionType,
      toolSlug: args.toolSlug,
      promptKey: args.promptKey,
      promptVersion: args.promptVersion,
      model: args.model,
      inputTokens: args.inputTokens,
      outputTokens: args.outputTokens,
      cachedInputTokens: args.cachedInputTokens,
      latencyMs: args.latencyMs,
      costCents,
      confidence: args.confidence,
      outcome: args.outcome,
      errorMessage: args.errorMessage,
      entityType: args.entityType,
      entityId: args.entityId,
      inputHash: args.inputHash,
      outputHash: args.outputHash,
      outputSummary: args.outputSummary,
      escalationId: args.escalationId,
      humanReviewClerkUserId: args.humanReviewClerkUserId,
      createdAt,
    });

    await insertAgentCost(ctx, {
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      entityType: args.entityType,
      entityId: args.entityId,
      model: args.model,
      actionId,
      costCents,
      latencyMs: args.latencyMs,
      inputUnits: (args.inputTokens ?? 0) + (args.cachedInputTokens ?? 0),
      outputUnits: args.outputTokens,
      outcome: agentCostOutcomeFromAction(
        args.outcome,
        Boolean(args.humanReviewClerkUserId),
      ),
      createdAt,
    });

    return actionId;
  },
});

export const linkEscalation = internalMutation({
  args: {
    actionId: v.id("agentActions"),
    escalationId: v.id("agentEscalations"),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.actionId, { escalationId: args.escalationId });
  },
});

export const listByEntity = query({
  args: {
    actorClerkUserId: v.optional(v.string()),
    entityType: v.string(),
    entityId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffIfProvided(ctx, args.actorClerkUserId);

    return await ctx.db
      .query("agentActions")
      .withIndex("by_entity", (q) =>
        q.eq("entityType", args.entityType).eq("entityId", args.entityId),
      )
      .order("desc")
      .take(cleanLimit(args.limit));
  },
});

export const listByWorker = query({
  args: {
    actorClerkUserId: v.optional(v.string()),
    workerSlug: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffIfProvided(ctx, args.actorClerkUserId);

    return await ctx.db
      .query("agentActions")
      .withIndex("by_worker_created", (q) =>
        q.eq("workerSlug", args.workerSlug),
      )
      .order("desc")
      .take(cleanLimit(args.limit));
  },
});

export const getDailyCostByWorker = query({
  args: {
    actorClerkUserId: v.optional(v.string()),
    workerSlug: v.string(),
    dayStartMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffIfProvided(ctx, args.actorClerkUserId);

    const dayStartMs = args.dayStartMs ?? startOfUtcDay(Date.now());
    const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;
    const rows = await ctx.db
      .query("agentActions")
      .withIndex("by_worker_created", (q) =>
        q
          .eq("workerSlug", args.workerSlug)
          .gte("createdAt", dayStartMs)
          .lt("createdAt", dayEndMs),
      )
      .collect();

    return {
      totalCents: rows.reduce((sum, row) => sum + row.costCents, 0),
      actionCount: rows.length,
    };
  },
});

function startOfUtcDay(ms: number) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
