import { ConvexError, v } from "convex/values";
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const workerStatus = v.union(
  v.literal("inactive"),
  v.literal("shadow"),
  v.literal("draft"),
  v.literal("assist"),
  v.literal("approval"),
  v.literal("autopilot_sampling"),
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

async function requireStaff(ctx: QueryCtx, actorClerkUserId: string) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
}

async function requireAdmin(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || actor.role !== "admin") {
    throw new ConvexError("Not authorized.");
  }
}

export const getBySlug = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("agentWorkers")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
  },
});

export const list = query({
  args: { actorClerkUserId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireStaffIfProvided(ctx, args.actorClerkUserId);
    return await ctx.db.query("agentWorkers").collect();
  },
});

export const setActivePromptVersion = mutation({
  args: {
    actorClerkUserId: v.string(),
    slug: v.string(),
    promptKey: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);

    const worker = await ctx.db
      .query("agentWorkers")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!worker) throw new ConvexError("Worker not found.");

    const prompt = await ctx.db
      .query("agentPrompts")
      .withIndex("by_key", (q) => q.eq("key", args.promptKey))
      .first();
    if (!prompt || prompt.status !== "active") {
      throw new ConvexError({
        code: "PROMPT_NOT_ACTIVE",
        promptKey: args.promptKey,
      });
    }
    if (prompt.workerSlug !== worker.slug) {
      throw new ConvexError({
        code: "PROMPT_WORKER_MISMATCH",
        workerSlug: worker.slug,
        promptWorkerSlug: prompt.workerSlug,
      });
    }

    const now = Date.now();
    await ctx.db.patch(worker._id, {
      activePromptVersionKey: args.promptKey,
      updatedAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_worker.prompt_changed",
      resourceType: "agentWorker",
      resourceId: String(worker._id),
      metadata: JSON.stringify({ slug: args.slug, promptKey: args.promptKey }),
      createdAt: now,
    });

    return await ctx.db.get(worker._id);
  },
});

export const setStatus = mutation({
  args: {
    actorClerkUserId: v.string(),
    slug: v.string(),
    status: workerStatus,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);

    const worker = await ctx.db
      .query("agentWorkers")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!worker) throw new ConvexError("Worker not found.");

    if (args.status === "autopilot_sampling") {
      await validateAutopilotSampling(ctx, worker);
    }

    const now = Date.now();
    await ctx.db.patch(worker._id, { status: args.status, updatedAt: now });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_worker.status_changed",
      resourceType: "agentWorker",
      resourceId: String(worker._id),
      metadata: JSON.stringify({ slug: args.slug, status: args.status }),
      createdAt: now,
    });

    return await ctx.db.get(worker._id);
  },
});

export const getMyCostToday = query({
  args: {
    actorClerkUserId: v.string(),
    workerSlug: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const sinceMs = new Date().setUTCHours(0, 0, 0, 0);
    const actions = args.workerSlug
      ? await ctx.db
          .query("agentActions")
          .withIndex("by_worker_created", (q) =>
            q.eq("workerSlug", args.workerSlug as string).gte("createdAt", sinceMs),
          )
          .collect()
      : (await ctx.db.query("agentActions").collect()).filter(
          (action) => action.createdAt >= sinceMs,
        );

    return {
      sinceMs,
      workerSlug: args.workerSlug,
      actionCount: actions.length,
      totalCents: actions.reduce((sum, action) => sum + action.costCents, 0),
    };
  },
});

async function validateAutopilotSampling(
  ctx: MutationCtx,
  worker: {
    slug: string;
    allowedToolSlugs: string[];
    activePromptVersionKey?: string;
  },
) {
  if (!worker.activePromptVersionKey) {
    throw new ConvexError({
      code: "AUTOPILOT_BLOCKED",
      reason: "missing_active_prompt",
      workerSlug: worker.slug,
    });
  }

  const prompt = await ctx.db
    .query("agentPrompts")
    .withIndex("by_key", (q) => q.eq("key", worker.activePromptVersionKey!))
    .first();
  if (!prompt || prompt.status !== "active") {
    throw new ConvexError({
      code: "AUTOPILOT_BLOCKED",
      reason: "prompt_not_active",
      workerSlug: worker.slug,
      promptKey: worker.activePromptVersionKey,
    });
  }

  const unavailableTools: string[] = [];
  for (const slug of worker.allowedToolSlugs) {
    const tool = await ctx.db
      .query("agentTools")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!tool || tool.status !== "active") {
      unavailableTools.push(slug);
    }
  }

  if (unavailableTools.length > 0) {
    throw new ConvexError({
      code: "AUTOPILOT_BLOCKED",
      reason: "tool_not_active",
      workerSlug: worker.slug,
      unavailableTools,
    });
  }
}
