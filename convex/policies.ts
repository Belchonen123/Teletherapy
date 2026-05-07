import { v } from "convex/values";
import { query, mutation, type MutationCtx } from "./_generated/server";
import { ConvexError } from "convex/values";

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
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const getDefault = query({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("practicePolicies")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();

    if (existing) return existing;

    return {
      key: "default" as const,
      cancelNoticeHours: 24,
      sameDayThresholdHours: 24,
      lateCancelFeeCents: 0,
      noShowFeeCents: 0,
      allowTherapistOverride: true,
      autoWriteOffSmallBalanceCents: 0,
      updatedAt: Date.now(),
    };
  },
});

export const upsertDefault = mutation({
  args: {
    actorClerkUserId: v.string(),
    cancelNoticeHours: v.number(),
    sameDayThresholdHours: v.number(),
    lateCancelFeeCents: v.number(),
    noShowFeeCents: v.number(),
    allowTherapistOverride: v.boolean(),
    autoWriteOffSmallBalanceCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Only admin should call this (enforced at UI layer too).
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!actor || actor.role !== "admin") {
      throw new ConvexError("Only admins can update practice policy.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("practicePolicies")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();

    const patch = {
      key: "default" as const,
      cancelNoticeHours: Math.max(
        0,
        Math.min(168, Math.floor(args.cancelNoticeHours)),
      ),
      sameDayThresholdHours: Math.max(
        0,
        Math.min(168, Math.floor(args.sameDayThresholdHours)),
      ),
      lateCancelFeeCents: Math.max(0, Math.floor(args.lateCancelFeeCents)),
      noShowFeeCents: Math.max(0, Math.floor(args.noShowFeeCents)),
      allowTherapistOverride: args.allowTherapistOverride,
      autoWriteOffSmallBalanceCents:
        args.autoWriteOffSmallBalanceCents !== undefined
          ? Math.max(0, Math.floor(args.autoWriteOffSmallBalanceCents))
          : (existing?.autoWriteOffSmallBalanceCents ?? 0),
      updatedAt: now,
    };

    const id = existing
      ? await (async () => {
          await ctx.db.patch(existing._id, patch);
          return existing._id;
        })()
      : await ctx.db.insert("practicePolicies", patch);

    await audit(
      ctx,
      args.actorClerkUserId,
      "policy.updated",
      "practicePolicy",
      String(id),
      {
        ...patch,
      },
    );
  },
});
