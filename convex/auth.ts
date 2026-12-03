import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";
import { resolveContextForActor } from "./patientAccess";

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

    if (user?.role === "patient" && user.email) {
      const therapist = await ctx.db
        .query("therapists")
        .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
        .unique();

      if (therapist) {
        return "therapist";
      }
    }

    return user?.role ?? "patient";
  },
});

export const getWorkspaceIdentity = query({
  args: {
    clerkUserId: v.string(),
    workspace: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("supervisor"),
      v.literal("admin"),
    ),
  },
  handler: async (ctx, args) => {
    const user = await findByClerkUserId(ctx, args.clerkUserId);
    if (!user || user.deletedAt) return null;

    const appUserName = [user.firstName, user.lastName]
      .filter(Boolean)
      .join(" ")
      .trim();

    if (args.workspace === "patient") {
      const context = await resolveContextForActor(ctx, args.clerkUserId);
      if (context.allowed && context.patient) {
        return {
          workspace: args.workspace,
          displayName: context.patient.displayName,
          secondary: user.email ?? null,
        };
      }
    }

    if (args.workspace === "therapist") {
      const byClerk = await ctx.db
        .query("therapists")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.clerkUserId),
        )
        .unique();
      const byEmail =
        byClerk || !user.email
          ? null
          : await ctx.db
              .query("therapists")
              .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
              .unique();
      const therapist = byClerk ?? byEmail;
      if (therapist) {
        return {
          workspace: args.workspace,
          displayName: therapist.displayName,
          secondary: therapist.credentials ?? user.email ?? null,
        };
      }
    }

    return {
      workspace: args.workspace,
      displayName: appUserName || user.email || "Signed in user",
      secondary: user.email ?? null,
    };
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
    actorDevRole: v.optional(appRole),
    targetClerkUserId: v.string(),
    role: appRole,
  },
  handler: async (ctx, args) => {
    const actor = await findByClerkUserId(ctx, args.actorClerkUserId);
    const actorRole = args.actorDevRole ?? actor?.role;

    if (actorRole !== "admin") {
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
