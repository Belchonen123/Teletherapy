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

function isStaffRole(role: string) {
  return staffRoles.has(role);
}

async function auditRoleChange(
  ctx: MutationCtx,
  actorId: string,
  clerkUserId: string,
  previousRole: string | undefined,
  nextRole: string,
) {
  if (previousRole === nextRole) {
    return;
  }

  await ctx.db.insert("auditEvents", {
    actorId,
    action: "role.changed",
    resourceType: "appUser",
    resourceId: clerkUserId,
    metadata: JSON.stringify({
      previousRole: previousRole ?? null,
      nextRole,
    }),
    createdAt: Date.now(),
  });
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
        mfaRequired: isStaffRole(existing.role),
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
      mfaRequired: isStaffRole(args.role),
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
        mfaRequired: isStaffRole(args.role),
        emailVerified: args.emailVerified,
        twoFactorEnabled: args.twoFactorEnabled,
        deletedAt: undefined,
        updatedAt: now,
      });
      await auditRoleChange(
        ctx,
        "clerk:webhook",
        args.clerkUserId,
        existing.role,
        args.role,
      );
    } else {
      await ctx.db.insert("appUsers", {
        clerkUserId: args.clerkUserId,
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        imageUrl: args.imageUrl,
        role: args.role,
        mfaRequired: isStaffRole(args.role),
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

export const currentRole = query({
  args: {
    clerkUserId: v.string(),
    devRole: v.optional(appRole),
  },
  handler: async (ctx, args) => {
    if (args.devRole) {
      return args.devRole;
    }

    const user = await findByClerkUserId(ctx, args.clerkUserId);

    return user?.role ?? "patient";
  },
});

export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("appUsers").order("desc").take(100);
  },
});

export const setUserRole = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetClerkUserId: v.string(),
    role: appRole,
  },
  handler: async (ctx, args) => {
    const actor = await findByClerkUserId(ctx, args.actorClerkUserId);

    if (actor?.role !== "admin") {
      throw new Error("Only admins can change user roles.");
    }

    const target = await findByClerkUserId(ctx, args.targetClerkUserId);

    if (!target) {
      throw new Error("Target user not found.");
    }

    await ctx.db.patch(target._id, {
      role: args.role,
      mfaRequired: isStaffRole(args.role),
      updatedAt: Date.now(),
    });

    await auditRoleChange(
      ctx,
      args.actorClerkUserId,
      args.targetClerkUserId,
      target.role,
      args.role,
    );

    return target._id;
  },
});
