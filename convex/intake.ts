import { v } from "convex/values";

import { type Id } from "./_generated/dataModel";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { resolvePatientIdForActor } from "./patientAccess";

const priorTherapy = v.union(
  v.literal("yes"),
  v.literal("no"),
  v.literal("not_sure"),
  v.literal("prefer_not_to_say"),
);

const therapistGenderPreference = v.union(
  v.literal("no_preference"),
  v.literal("woman"),
  v.literal("man"),
  v.literal("nonbinary"),
  v.literal("self_describe"),
);

const encryptedIntakeFields = v.object({
  encryptedWhatBringsYouHere: v.optional(v.string()),
  encryptedPriorTherapyDetails: v.optional(v.string()),
  encryptedCurrentMedications: v.optional(v.string()),
  encryptedEmergencyContactName: v.optional(v.string()),
  encryptedEmergencyContactPhone: v.optional(v.string()),
  encryptedEmergencyContactRelationship: v.optional(v.string()),
  encryptedTherapistGenderSelfDescribe: v.optional(v.string()),
  encryptedClinicalSummary: v.optional(v.string()),
});

async function findLatestByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  return await ctx.db
    .query("intakeResponses")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "intakeResponse",
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const getMine = query({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const context = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
    );

    if (!context.patientId) {
      return null;
    }

    return await findLatestByClerkUserId(ctx, context.patientId);
  },
});

export const saveMine = mutation({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    encryptedFields: encryptedIntakeFields,
    symptoms: v.array(v.string()),
    priorTherapy: v.optional(priorTherapy),
    therapistGenderPreference,
    preferredLanguages: v.array(v.string()),
    specialtyInterests: v.array(v.string()),
    intakeStep: v.number(),
    completed: v.boolean(),
    savedForLater: v.boolean(),
    durationMs: v.optional(v.number()),
    summaryStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("generated"),
        v.literal("fallback"),
        v.literal("failed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const context = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );

    if (!context.patientId) {
      throw new Error("Unable to create patient record.");
    }

    const patientId = context.patientId;
    const now = Date.now();
    const existing = await findLatestByClerkUserId(ctx, patientId);
    const patch = {
      ...args.encryptedFields,
      symptoms: args.symptoms,
      priorTherapy: args.priorTherapy,
      therapistGenderPreference: args.therapistGenderPreference,
      preferredLanguages: args.preferredLanguages,
      specialtyInterests: args.specialtyInterests,
      intakeStep: args.intakeStep,
      status: args.completed ? ("submitted" as const) : ("draft" as const),
      savedForLaterAt: args.savedForLater ? now : undefined,
      submittedAt: args.completed ? now : undefined,
      durationMs: args.durationMs,
      summaryStatus: args.summaryStatus,
      updatedAt: now,
    };

    let intakeResponseId;

    if (existing) {
      intakeResponseId = existing._id;
      await ctx.db.patch(existing._id, patch);
    } else {
      intakeResponseId = await ctx.db.insert("intakeResponses", {
        clerkUserId: args.clerkUserId,
        patientId,
        ...patch,
        createdAt: now,
      });
    }

    await audit(
      ctx,
      args.clerkUserId,
      "intake.presenting_concerns.saved",
      intakeResponseId,
      {
        completed: args.completed,
        savedForLater: args.savedForLater,
        intakeStep: args.intakeStep,
        symptomCount: args.symptoms.length,
        specialtyInterestCount: args.specialtyInterests.length,
        durationMs: args.durationMs ?? null,
        summaryStatus: args.summaryStatus ?? null,
      },
    );

    return await ctx.db.get(intakeResponseId);
  },
});
