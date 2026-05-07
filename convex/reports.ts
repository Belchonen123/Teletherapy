import { v } from "convex/values";
import { ConvexError } from "convex/values";

import { query } from "./_generated/server";

export const cancellationReasonsSummary = query({
  args: {
    actorClerkUserId: v.string(),
    lookbackDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();

    if (!actor || actor.deletedAt || actor.role !== "admin") {
      throw new ConvexError("Only admins can view this report.");
    }

    const days = Math.min(
      365,
      Math.max(1, Math.floor(args.lookbackDays ?? 90)),
    );
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const events = await ctx.db
      .query("appointmentEvents")
      .withIndex("by_event_type", (q) => q.eq("eventType", "cancelled"))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .collect();

    const counts: Record<string, number> = {};
    for (const evt of events) {
      const reason = evt.reason ?? "unspecified";
      counts[reason] = (counts[reason] ?? 0) + 1;
    }

    const rows = Object.entries(counts)
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);

    return {
      lookbackDays: days,
      total: events.length,
      rows,
    };
  },
});
