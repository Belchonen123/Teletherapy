import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";

const encryptedPatientPatch = v.object({
  encryptedFirstName: v.optional(v.string()),
  encryptedLastName: v.optional(v.string()),
  encryptedPreferredName: v.optional(v.string()),
  encryptedDateOfBirth: v.optional(v.string()),
  encryptedEmail: v.optional(v.string()),
  encryptedPhone: v.optional(v.string()),
  encryptedAddressLine1: v.optional(v.string()),
  encryptedAddressLine2: v.optional(v.string()),
  encryptedCity: v.optional(v.string()),
  encryptedStateOfResidence: v.optional(v.string()),
  encryptedPostalCode: v.optional(v.string()),
});

async function findPatientByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "patient",
    resourceId: actorId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const getRegistrationByClerkId = query({
  args: {
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    return await findPatientByClerkUserId(ctx, args.clerkUserId);
  },
});

export const saveRegistration = mutation({
  args: {
    clerkUserId: v.string(),
    encryptedFields: encryptedPatientPatch,
    registrationStep: v.number(),
    completed: v.boolean(),
    savedForLater: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await findPatientByClerkUserId(ctx, args.clerkUserId);
    const patch = {
      ...args.encryptedFields,
      registrationStep: args.registrationStep,
      registrationCompletedAt: args.completed ? now : undefined,
      savedForLaterAt: args.savedForLater ? now : undefined,
      status: args.completed ? ("active" as const) : ("intake" as const),
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("patients", {
        clerkUserId: args.clerkUserId,
        displayName: "Encrypted patient intake",
        ...patch,
        createdAt: now,
      });
    }

    await audit(ctx, args.clerkUserId, "patient_registration.saved", {
      registrationStep: args.registrationStep,
      completed: args.completed,
      savedForLater: args.savedForLater,
      encryptedFieldNames: Object.keys(args.encryptedFields),
    });

    return await findPatientByClerkUserId(ctx, args.clerkUserId);
  },
});
