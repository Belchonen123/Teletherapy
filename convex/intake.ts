import { v } from "convex/values";

import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";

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

async function findPatientByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function ensurePatient(ctx: MutationCtx, clerkUserId: string) {
  const existing = await findPatientByClerkUserId(ctx, clerkUserId);

  if (existing) {
    return existing;
  }

  const now = Date.now();
  const patientId = await ctx.db.insert("patients", {
    clerkUserId,
    displayName: "Encrypted patient intake",
    status: "intake",
    createdAt: now,
    updatedAt: now,
  });

  return await ctx.db.get(patientId);
}

async function findLatestByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("intakeResponses")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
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
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    return await findLatestByClerkUserId(ctx, args.clerkUserId);
  },
});

export const saveMine = mutation({
  args: {
    clerkUserId: v.string(),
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
    const patient = await ensurePatient(ctx, args.clerkUserId);

    if (!patient) {
      throw new Error("Unable to create patient record.");
    }

    const now = Date.now();
    const existing = await findLatestByClerkUserId(ctx, args.clerkUserId);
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
        patientId: patient._id,
        ...patch,
        createdAt: now,
      });
    }

    await audit(ctx, args.clerkUserId, "intake.presenting_concerns.saved", intakeResponseId, {
      completed: args.completed,
      savedForLater: args.savedForLater,
      intakeStep: args.intakeStep,
      symptomCount: args.symptoms.length,
      specialtyInterestCount: args.specialtyInterests.length,
      durationMs: args.durationMs ?? null,
      summaryStatus: args.summaryStatus ?? null,
    });

    return await ctx.db.get(intakeResponseId);
  },
});
