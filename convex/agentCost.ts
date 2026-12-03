import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  insertAgentCost,
  type AgentCostOutcome,
} from "./agentCostHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const costOutcome = v.union(
  v.literal("success"),
  v.literal("failed"),
  v.literal("escalated"),
  v.literal("human_review"),
  v.literal("avoided"),
);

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

function startOfUtcDay(ms: number) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function summarizeRows(rows: Array<{ costCents: number; createdAt: number }>) {
  return {
    rowCount: rows.length,
    totalCostCents: rows.reduce((sum, row) => sum + row.costCents, 0),
    firstAt: rows.reduce<number | undefined>(
      (min, row) => (min === undefined ? row.createdAt : Math.min(min, row.createdAt)),
      undefined,
    ),
    lastAt: rows.reduce<number | undefined>(
      (max, row) => (max === undefined ? row.createdAt : Math.max(max, row.createdAt)),
      undefined,
    ),
  };
}

export const recordAgentCost = mutation({
  args: {
    actorClerkUserId: v.string(),
    workerSlug: v.string(),
    workflowKey: v.string(),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    model: v.optional(v.string()),
    vendor: v.optional(v.string()),
    actionId: v.optional(v.id("agentActions")),
    costCents: v.number(),
    latencyMs: v.optional(v.number()),
    inputUnits: v.optional(v.number()),
    outputUnits: v.optional(v.number()),
    outcome: costOutcome,
    createdAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    return await insertAgentCost(ctx, {
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      entityType: args.entityType,
      entityId: args.entityId,
      model: args.model,
      vendor: args.vendor,
      actionId: args.actionId,
      costCents: args.costCents,
      latencyMs: args.latencyMs,
      inputUnits: args.inputUnits,
      outputUnits: args.outputUnits,
      outcome: args.outcome as AgentCostOutcome,
      createdAt: args.createdAt,
    });
  },
});

export const listAgentCostByWorker = query({
  args: {
    actorClerkUserId: v.string(),
    workerSlug: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    return await ctx.db
      .query("agentCost")
      .withIndex("by_worker_created", (q) => q.eq("workerSlug", args.workerSlug))
      .order("desc")
      .take(limit);
  },
});

export const listAgentCostByWorkflow = query({
  args: {
    actorClerkUserId: v.string(),
    workflowKey: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    return await ctx.db
      .query("agentCost")
      .withIndex("by_workflow_created", (q) => q.eq("workflowKey", args.workflowKey))
      .order("desc")
      .take(limit);
  },
});

export const listAgentCostByEntity = query({
  args: {
    actorClerkUserId: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    return await ctx.db
      .query("agentCost")
      .withIndex("by_entity", (q) =>
        q.eq("entityType", args.entityType).eq("entityId", args.entityId),
      )
      .order("desc")
      .take(limit);
  },
});

export const summarizeAgentCost = query({
  args: {
    actorClerkUserId: v.string(),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const days = Math.max(1, Math.min(90, Math.floor(args.days ?? 30)));
    const sinceMs = startOfUtcDay(now) - (days - 1) * 24 * 60 * 60 * 1000;
    const rows = (await ctx.db.query("agentCost").collect()).filter(
      (row) => row.createdAt >= sinceMs,
    );

    const byWorker = new Map<string, typeof rows>();
    const byWorkflow = new Map<string, typeof rows>();
    const byOutcome = new Map<string, typeof rows>();
    const byVendorModel = new Map<string, typeof rows>();

    for (const row of rows) {
      byWorker.set(row.workerSlug, [...(byWorker.get(row.workerSlug) ?? []), row]);
      byWorkflow.set(row.workflowKey, [
        ...(byWorkflow.get(row.workflowKey) ?? []),
        row,
      ]);
      byOutcome.set(row.outcome, [...(byOutcome.get(row.outcome) ?? []), row]);
      const vendorModel = `${row.vendor ?? "unknown"}:${row.model ?? "unknown"}`;
      byVendorModel.set(vendorModel, [
        ...(byVendorModel.get(vendorModel) ?? []),
        row,
      ]);
    }

    return {
      sinceMs,
      throughMs: now,
      ...summarizeRows(rows),
      humanReviewCount: rows.filter(
        (row) => row.outcome === "human_review" || row.outcome === "escalated",
      ).length,
      humanReviewMinutes: null as number | null,
      byWorker: Array.from(byWorker.entries()).map(([workerSlug, group]) => ({
        workerSlug,
        ...summarizeRows(group),
      })),
      byWorkflow: Array.from(byWorkflow.entries()).map(([workflowKey, group]) => ({
        workflowKey,
        ...summarizeRows(group),
      })),
      byOutcome: Array.from(byOutcome.entries()).map(([outcome, group]) => ({
        outcome,
        ...summarizeRows(group),
      })),
      byVendorModel: Array.from(byVendorModel.entries()).map(([key, group]) => {
        const [vendor, model] = key.split(":");
        return { vendor, model, ...summarizeRows(group) };
      }),
    };
  },
});
