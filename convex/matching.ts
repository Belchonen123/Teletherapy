import { v } from "convex/values";
import { ConvexError } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { resolvePatientIdForActor } from "./patientAccess";
import { type Id } from "./_generated/dataModel";

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function isStaff(role: string) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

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

export const getCachedForActor = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    if (!resolved.patientId) {
      return null;
    }

    const now = Date.now();
    const cached = await ctx.db
      .query("therapistMatchCaches")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .unique();

    if (!cached || cached.expiresAt <= now) {
      return null;
    }

    return cached;
  },
});

export const saveCacheForActor = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    hardConstraints: v.object({
      stateOfResidence: v.optional(v.string()),
      insurance: v.optional(v.string()),
      acceptingNewPatientsOnly: v.boolean(),
    }),
    model: v.optional(v.string()),
    matches: v.array(
      v.object({
        therapistId: v.id("therapists"),
        score: v.number(),
        explanation: v.string(),
      }),
    ),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );

    if (!resolved.patientId) {
      throw new ConvexError("No patient context found.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("therapistMatchCaches")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .unique();

    const patch = {
      clerkUserId: args.actorClerkUserId,
      patientId: resolved.patientId,
      hardConstraints: args.hardConstraints,
      model: args.model,
      matches: args.matches,
      expiresAt: args.expiresAt,
      updatedAt: now,
    };

    let cacheId: Id<"therapistMatchCaches">;

    if (existing) {
      cacheId = existing._id;
      await ctx.db.patch(existing._id, patch);
    } else {
      cacheId = await ctx.db.insert("therapistMatchCaches", {
        ...patch,
        createdAt: now,
      });
    }

    await audit(
      ctx,
      args.actorClerkUserId,
      "matching.cache_saved",
      "therapistMatchCache",
      cacheId,
      {
        patientId: resolved.patientId,
        matchCount: args.matches.length,
        expiresAt: args.expiresAt,
        contextMode: resolved.mode,
        model: args.model ?? null,
      },
    );

    return cacheId;
  },
});

export const listOverridesForActor = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    if (!resolved.patientId) {
      return [];
    }

    return await ctx.db
      .query("therapistMatchOverrides")
      .withIndex("by_patient_active", (q) =>
        q.eq("patientId", resolved.patientId).eq("active", true),
      )
      .collect();
  },
});

export const setOverride = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    reason: v.optional(v.string()),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || !isStaff(actor.role)) {
      throw new ConvexError("Only staff can manage overrides.");
    }

    const now = Date.now();

    const existing = await ctx.db
      .query("therapistMatchOverrides")
      .withIndex("by_patient_active", (q) =>
        q.eq("patientId", args.patientId).eq("active", true),
      )
      .collect();

    for (const row of existing) {
      await ctx.db.patch(row._id, { active: false, updatedAt: now });
    }

    const overrideId = await ctx.db.insert("therapistMatchOverrides", {
      patientId: args.patientId,
      therapistId: args.therapistId,
      staffClerkUserId: args.actorClerkUserId,
      reason: args.reason?.trim(),
      active: args.active,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "matching.override_set",
      "therapistMatchOverride",
      overrideId,
      {
        patientId: args.patientId,
        therapistId: args.therapistId,
        active: args.active,
      },
    );

    return overrideId;
  },
});

export const recordSelection = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    therapistId: v.id("therapists"),
    source: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    if (!resolved.patientId) {
      throw new ConvexError("No patient context found.");
    }

    const now = Date.now();
    const selectionId = await ctx.db.insert("therapistMatchSelections", {
      patientId: resolved.patientId,
      therapistId: args.therapistId,
      clerkUserId: args.actorClerkUserId,
      source: args.source?.trim(),
      createdAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "matching.selection_recorded",
      "therapistMatchSelection",
      selectionId,
      {
        patientId: resolved.patientId,
        therapistId: args.therapistId,
        source: args.source ?? null,
        contextMode: resolved.mode,
      },
    );

    return selectionId;
  },
});
