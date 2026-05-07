import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

export const _auditReminderRun = internalMutation({
  args: { ranAt: v.number(), rows: v.number() },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: "handoff.reminder_run",
      resourceType: "system",
      resourceId: "handoff",
      metadata: JSON.stringify({ ranAt: args.ranAt, rows: args.rows }).slice(
        0,
        5000,
      ),
      createdAt: Date.now(),
    });
  },
});
