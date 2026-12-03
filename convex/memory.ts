import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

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

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

async function requireAdmin(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await requireStaff(ctx, clerkUserId);
  if (actor.role !== "admin") throw new ConvexError("Not authorized.");
  return actor;
}

function cleanLimit(limit?: number) {
  return Math.max(1, Math.min(200, Math.floor(limit ?? 50)));
}

export const recordEpisode = internalMutation({
  args: {
    entityType: v.string(),
    entityId: v.string(),
    workerSlug: v.string(),
    workflowKey: v.string(),
    eventType: v.string(),
    summary: v.string(),
    sourceRefsJson: v.string(),
    occurredAt: v.number(),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("memoryEpisodic", {
      entityType: args.entityType,
      entityId: args.entityId,
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      eventType: args.eventType,
      summary: args.summary.slice(0, 1200),
      sourceRefsJson: args.sourceRefsJson.slice(0, 20000),
      occurredAt: args.occurredAt,
      createdAt: Date.now(),
    });
  },
});

export const episodesForEntity = query({
  args: {
    actorClerkUserId: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    return await ctx.db
      .query("memoryEpisodic")
      .withIndex("by_entity_occurred", (q) =>
        q.eq("entityType", args.entityType).eq("entityId", args.entityId),
      )
      .order("desc")
      .take(cleanLimit(args.limit));
  },
});

export const proposeFact = internalMutation({
  args: {
    entityType: v.string(),
    entityId: v.string(),
    factKey: v.string(),
    factValue: v.string(),
    confidence: v.number(),
    source: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("memorySemantic")
      .withIndex("by_entity_key", (q) =>
        q
          .eq("entityType", args.entityType)
          .eq("entityId", args.entityId)
          .eq("factKey", args.factKey),
      )
      .filter((q) => q.eq(q.field("status"), "active"))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { status: "retired", updatedAt: now });
    }

    return await ctx.db.insert("memorySemantic", {
      entityType: args.entityType,
      entityId: args.entityId,
      factKey: args.factKey,
      factValue: args.factValue.slice(0, 4000),
      confidence: Math.max(0, Math.min(1, args.confidence)),
      source: args.source.slice(0, 500),
      supersedesId: existing?._id,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const factsForEntity = query({
  args: {
    actorClerkUserId: v.string(),
    entityType: v.string(),
    entityId: v.string(),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db
      .query("memorySemantic")
      .withIndex("by_entity_key", (q) =>
        q.eq("entityType", args.entityType).eq("entityId", args.entityId),
      )
      .collect();
    return rows.filter((row) => row.status === "active");
  },
});

export const verifyFact = mutation({
  args: {
    actorClerkUserId: v.string(),
    id: v.id("memorySemantic"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    await ctx.db.patch(args.id, {
      verifiedByClerkUserId: args.actorClerkUserId,
      verifiedAt: Date.now(),
      updatedAt: Date.now(),
    });
    return await ctx.db.get(args.id);
  },
});

export const activePlaybook = internalQuery({
  args: {
    workflowKey: v.string(),
    scopeKey: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("memoryProcedural")
      .withIndex("by_workflow_scope", (q) =>
        q
          .eq("workflowKey", args.workflowKey)
          .eq("scopeKey", args.scopeKey)
          .eq("status", "active"),
      )
      .order("desc")
      .first();
  },
});

export const listPlaybooks = query({
  args: {
    actorClerkUserId: v.string(),
    workflowKey: v.optional(v.string()),
    status: v.optional(v.union(v.literal("active"), v.literal("retired"))),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db.query("memoryProcedural").collect();
    return rows
      .filter((row) => !args.workflowKey || row.workflowKey === args.workflowKey)
      .filter((row) => !args.status || row.status === args.status)
      .sort((a, b) => b.effectiveAt - a.effectiveAt)
      .slice(0, cleanLimit(args.limit));
  },
});

export const upsertPlaybook = mutation({
  args: {
    actorClerkUserId: v.string(),
    workflowKey: v.string(),
    scopeKey: v.string(),
    ruleText: v.string(),
    inputsJson: v.optional(v.string()),
    ownerRole: v.string(),
    version: v.string(),
    effectiveAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    status: v.optional(v.union(v.literal("active"), v.literal("retired"))),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);
    const now = Date.now();
    const status = args.status ?? "active";

    if (status === "active") {
      const activeRows = await ctx.db
        .query("memoryProcedural")
        .withIndex("by_workflow_scope", (q) =>
          q
            .eq("workflowKey", args.workflowKey)
            .eq("scopeKey", args.scopeKey)
            .eq("status", "active"),
        )
        .collect();
      await Promise.all(
        activeRows.map((row) =>
          ctx.db.patch(row._id, { status: "retired", updatedAt: now }),
        ),
      );
    }

    return await ctx.db.insert("memoryProcedural", {
      workflowKey: args.workflowKey,
      scopeKey: args.scopeKey,
      ruleText: args.ruleText.slice(0, 5000),
      inputsJson: args.inputsJson?.slice(0, 20000),
      ownerRole: args.ownerRole,
      version: args.version,
      effectiveAt: args.effectiveAt ?? now,
      expiresAt: args.expiresAt,
      status,
      createdAt: now,
      updatedAt: now,
    });
  },
});
