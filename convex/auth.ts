import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

const staffRoles = new Set(["therapist", "supervisor", "admin"]);

async function findByClerkUserId(
  ctx: MutationCtx | QueryCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

export const syncSignedInUser = mutation({
  args: {
    clerkUserId: v.string(),
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    role: appRole,
    emailVerified: v.boolean(),
    twoFactorEnabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await findByClerkUserId(ctx, args.clerkUserId);
    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        role: args.role,
        emailVerified: args.emailVerified,
        twoFactorEnabled: args.twoFactorEnabled,
        deletedAt: undefined,
        updatedAt: now,
        lastSignInAt: now,
      });

      return existing._id;
    }

    return await ctx.db.insert("appUsers", {
      clerkUserId: args.clerkUserId,
      email: args.email,
      firstName: args.firstName,
      lastName: args.lastName,
      imageUrl: args.imageUrl,
      role: args.role,
      mfaRequired: staffRoles.has(args.role),
      emailVerified: args.emailVerified,
      twoFactorEnabled: args.twoFactorEnabled,
      createdAt: now,
      updatedAt: now,
      lastSignInAt: now,
    });
  },
});

export const upsertFromWebhook = mutation({
  args: {
    clerkUserId: v.string(),
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    role: appRole,
    emailVerified: v.boolean(),
    twoFactorEnabled: v.boolean(),
    webhookEventId: v.string(),
    webhookEventType: v.string(),
  },
  handler: async (ctx, args) => {
    const existingEvent = await ctx.db
      .query("clerkWebhookEvents")
      .withIndex("by_event_id", (q) => q.eq("eventId", args.webhookEventId))
      .unique();

    if (existingEvent) {
      return existingEvent._id;
    }

    const now = Date.now();
    const existing = await findByClerkUserId(ctx, args.clerkUserId);

    if (existing) {
      await ctx.db.patch(existing._id, {
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        role: args.role,
        mfaRequired: staffRoles.has(args.role),
        emailVerified: args.emailVerified,
        twoFactorEnabled: args.twoFactorEnabled,
        deletedAt: undefined,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("appUsers", {
        clerkUserId: args.clerkUserId,
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        role: args.role,
        mfaRequired: staffRoles.has(args.role),
        emailVerified: args.emailVerified,
        twoFactorEnabled: args.twoFactorEnabled,
        createdAt: now,
        updatedAt: now,
      });
    }

    return await ctx.db.insert("clerkWebhookEvents", {
      eventId: args.webhookEventId,
      eventType: args.webhookEventType,
      clerkUserId: args.clerkUserId,
      processedAt: now,
    });
  },
});

export const markDeletedFromWebhook = mutation({
  args: {
    clerkUserId: v.string(),
    webhookEventId: v.string(),
    webhookEventType: v.string(),
  },
  handler: async (ctx, args) => {
    const existingEvent = await ctx.db
      .query("clerkWebhookEvents")
      .withIndex("by_event_id", (q) => q.eq("eventId", args.webhookEventId))
      .unique();

    if (existingEvent) {
      return existingEvent._id;
    }

    const now = Date.now();
    const existing = await findByClerkUserId(ctx, args.clerkUserId);

    if (existing) {
      await ctx.db.patch(existing._id, {
        deletedAt: now,
        updatedAt: now,
      });
    }

    return await ctx.db.insert("clerkWebhookEvents", {
      eventId: args.webhookEventId,
      eventType: args.webhookEventType,
      clerkUserId: args.clerkUserId,
      processedAt: now,
    });
  },
});

export const currentByClerkId = query({
  args: {
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    return await findByClerkUserId(ctx, args.clerkUserId);
  },
});
