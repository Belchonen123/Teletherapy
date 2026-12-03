import { ConvexError, v } from "convex/values";
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const toolStatus = v.union(
  v.literal("active"),
  v.literal("disabled"),
  v.literal("deprecated"),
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
      .query("agentTools")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
  },
});

export const list = query({
  args: { actorClerkUserId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireStaffIfProvided(ctx, args.actorClerkUserId);
    return await ctx.db.query("agentTools").collect();
  },
});

export const setStatus = mutation({
  args: {
    actorClerkUserId: v.string(),
    slug: v.string(),
    status: toolStatus,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);

    const row = await ctx.db
      .query("agentTools")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!row) throw new ConvexError("Tool not found.");

    const now = Date.now();
    await ctx.db.patch(row._id, { status: args.status, updatedAt: now });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_tool.status_changed",
      resourceType: "agentTool",
      resourceId: String(row._id),
      metadata: JSON.stringify({ slug: args.slug, status: args.status }),
      createdAt: now,
    });

    return await ctx.db.get(row._id);
  },
});

export const deprecate = mutation({
  args: {
    actorClerkUserId: v.string(),
    slug: v.string(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.actorClerkUserId);

    const row = await ctx.db
      .query("agentTools")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!row) throw new ConvexError("Tool not found.");

    const now = Date.now();
    await ctx.db.patch(row._id, { status: "deprecated", updatedAt: now });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "agent_tool.deprecated",
      resourceType: "agentTool",
      resourceId: String(row._id),
      metadata: JSON.stringify({ slug: args.slug }),
      createdAt: now,
    });

    return await ctx.db.get(row._id);
  },
});
