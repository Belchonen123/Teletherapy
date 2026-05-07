import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";

const windowMs = 60 * 60 * 1000;
const maxRequestsPerWindow = 3;

export const create = mutation({
  args: {
    clinicName: v.string(),
    contactName: v.string(),
    email: v.string(),
    phone: v.string(),
    numberOfTherapists: v.number(),
    currentEhr: v.string(),
    biggestPainPoint: v.string(),
    source: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    rateLimitKey: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existingLimit = await ctx.db
      .query("demoRequestRateLimits")
      .withIndex("by_key", (q) => q.eq("key", args.rateLimitKey))
      .unique();

    if (existingLimit && now - existingLimit.windowStart < windowMs) {
      if (existingLimit.count >= maxRequestsPerWindow) {
        throw new ConvexError(
          "Too many demo requests. Please try again later.",
        );
      }

      await ctx.db.patch(existingLimit._id, {
        count: existingLimit.count + 1,
        updatedAt: now,
      });
    } else if (existingLimit) {
      await ctx.db.patch(existingLimit._id, {
        count: 1,
        windowStart: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("demoRequestRateLimits", {
        key: args.rateLimitKey,
        count: 1,
        windowStart: now,
        updatedAt: now,
      });
    }

    return await ctx.db.insert("demoRequests", {
      clinicName: args.clinicName,
      contactName: args.contactName,
      email: args.email.toLowerCase(),
      phone: args.phone,
      numberOfTherapists: args.numberOfTherapists,
      currentEhr: args.currentEhr,
      biggestPainPoint: args.biggestPainPoint,
      source: args.source,
      userAgent: args.userAgent,
      ipHash: args.rateLimitKey,
      status: "new",
      notificationStatus: "pending",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const markNotification = mutation({
  args: {
    id: v.id("demoRequests"),
    status: v.union(
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      notificationStatus: args.status,
      notificationError: args.error,
      updatedAt: Date.now(),
    });
  },
});

export const latest = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("demoRequests")
      .withIndex("by_created_at")
      .order("desc")
      .take(args.limit ?? 10);
  },
});
