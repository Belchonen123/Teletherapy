import { ConvexError, v } from "convex/values";
import {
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

function canManagePrompts(role: AppRole) {
  return role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

async function requirePromptManager(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !canManagePrompts(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

function promptFamily(key: string) {
  return key.replace(/\.v\d+$/, "");
}

export const getActive = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("agentPrompts")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .filter((q) => q.eq(q.field("status"), "active"))
      .first();
  },
});

export const list = query({
  args: {
    actorClerkUserId: v.string(),
    workerSlug: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    if (args.workerSlug) {
      return await ctx.db
        .query("agentPrompts")
        .withIndex("by_worker", (q) => q.eq("workerSlug", args.workerSlug!))
        .collect();
    }

    return await ctx.db.query("agentPrompts").collect();
  },
});

export const createDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    key: v.string(),
    workerSlug: v.string(),
    version: v.string(),
    systemPromptRef: v.string(),
    outputShape: v.optional(v.string()),
    changelog: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requirePromptManager(ctx, args.actorClerkUserId);

    const now = Date.now();
    const promptId = await ctx.db.insert("agentPrompts", {
      key: args.key,
      workerSlug: args.workerSlug,
      version: args.version,
      systemPromptRef: args.systemPromptRef,
      outputShape: args.outputShape,
      changelog: args.changelog,
      status: "draft",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_prompt.draft_created",
      resourceType: "agentPrompt",
      resourceId: String(promptId),
      metadata: JSON.stringify({ key: args.key, workerSlug: args.workerSlug }),
      createdAt: now,
    });

    return promptId;
  },
});

export const activate = mutation({
  args: {
    actorClerkUserId: v.string(),
    promptId: v.id("agentPrompts"),
  },
  handler: async (ctx, args) => {
    await requirePromptManager(ctx, args.actorClerkUserId);

    const row = await ctx.db.get(args.promptId);
    if (!row) throw new ConvexError("Prompt not found.");

    const now = Date.now();
    const family = promptFamily(row.key);
    const activeForWorker = await ctx.db
      .query("agentPrompts")
      .withIndex("by_worker", (q) =>
        q.eq("workerSlug", row.workerSlug).eq("status", "active"),
      )
      .collect();

    for (const active of activeForWorker) {
      if (active._id !== row._id && promptFamily(active.key) === family) {
        await ctx.db.patch(active._id, { status: "retired", updatedAt: now });
      }
    }

    await ctx.db.patch(row._id, {
      status: "active",
      approvedByClerkUserId: args.actorClerkUserId,
      approvedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_prompt.activated",
      resourceType: "agentPrompt",
      resourceId: String(row._id),
      metadata: JSON.stringify({ key: row.key, workerSlug: row.workerSlug }),
      createdAt: now,
    });

    return await ctx.db.get(row._id);
  },
});
