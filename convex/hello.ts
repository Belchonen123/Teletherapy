import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const status = query({
  args: {},
  handler: async (ctx) => {
    const latest = await ctx.db
      .query("connectionChecks")
      .withIndex("by_created_at")
      .order("desc")
      .first();

    return {
      ok: true,
      message: "Convex is connected to Teletherapy.",
      latest,
      checkedAt: Date.now(),
    };
  },
});

export const recordCheck = mutation({
  args: {
    message: v.optional(v.string()),
    source: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    return await ctx.db.insert("connectionChecks", {
      message: args.message ?? "Hello from the Teletherapy Next.js app.",
      source: args.source ?? "app",
      createdAt: now,
    });
  },
});
