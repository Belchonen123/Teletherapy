import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { type Id } from "./_generated/dataModel";
import { v } from "convex/values";

import {
  confidentialityAgeForState,
  resolveContextForActor as accessResolveContextForActor,
  resolvePatientIdForActor as accessResolvePatientIdForActor,
} from "./patientAccess";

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

const guardianDetails = v.object({
  guardianClerkUserId: v.optional(v.string()),
  guardianName: v.string(),
  guardianEmail: v.optional(v.string()),
  guardianPhone: v.optional(v.string()),
  guardianRelationship: v.optional(v.string()),
  guardianRole: v.union(
    v.literal("primary"),
    v.literal("secondary"),
    v.literal("financial_authority"),
    v.literal("shared"),
  ),
  canMakeMedicalDecisions: v.boolean(),
  canMakeFinancialDecisions: v.boolean(),
  canReceiveClinicalCopy: v.boolean(),
  sharedCustody: v.optional(v.boolean()),
});

const sharedGuardians = v.array(guardianDetails);

function normalizeDateToAge(isAdultDate?: string) {
  if (!isAdultDate) {
    return null;
  }

  const parsed = new Date(`${isAdultDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
    return null;
  }

  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDelta = today.getMonth() - parsed.getMonth();

  if (
    monthDelta < 0 ||
    (monthDelta === 0 && today.getDate() < parsed.getDate())
  ) {
    age -= 1;
  }

  return age;
}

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
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "patient",
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

async function getPatientById(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  return await ctx.db.get(patientId);
}

function buildMinorProfileDisplayName(args: {
  preferredName?: string;
  firstName?: string;
  lastName?: string;
}) {
  if (args.preferredName?.trim()) {
    return args.preferredName.trim();
  }

  const first = args.firstName?.trim() ?? "";
  const last = args.lastName?.trim() ?? "";

  return `${first} ${last}`.trim() || "Encrypted patient intake";
}

function shouldReplaceDisplayName(displayName: string | undefined) {
  return !displayName?.trim() || displayName === "Encrypted patient intake";
}

export const resolveContextForActor = query({
  args: {
    actorClerkUserId: v.string(),
    activePatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    return await accessResolveContextForActor(
      ctx,
      args.actorClerkUserId,
      args.activePatientId,
    );
  },
});

export const getPatientByContext = query({
  args: {
    actorClerkUserId: v.string(),
    activePatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const result = await accessResolveContextForActor(
      ctx,
      args.actorClerkUserId,
      args.activePatientId,
    );

    if (!result.allowed) {
      return null;
    }

    return {
      allowed: result.allowed,
      mode: result.mode,
      patientId: result.patientId ?? null,
      patient: result.patient,
      guardianRelationship: result.guardianRelationship,
      canMakeMedicalDecisions: result.canMakeMedicalDecisions,
      canMakeFinancialDecisions: result.canMakeFinancialDecisions,
      canReceiveClinicalCopy: result.canReceiveClinicalCopy,
    };
  },
});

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
    actorClerkUserId: v.string(),
    encryptedFields: encryptedPatientPatch,
    registrationStep: v.number(),
    completed: v.boolean(),
    savedForLater: v.boolean(),
    targetPatientId: v.optional(v.id("patients")),
    stateOfResidence: v.optional(v.string()),
    dateOfBirth: v.optional(v.string()),
    isMinor: v.optional(v.boolean()),
    minorNeedsGuardianMediation: v.optional(v.boolean()),
    guardians: v.optional(sharedGuardians),
    financialDecisionAuthority: v.optional(
      v.union(v.literal("guardian"), v.literal("shared"), v.literal("patient")),
    ),
    guardianConsentState: v.optional(v.string()),
    isGuardianManagedMinor: v.optional(v.boolean()),
    preferredName: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const { patientId, mode } = await accessResolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    const existing = await getPatientById(ctx, patientId);
    const minorStateCode = args.stateOfResidence?.toUpperCase();
    const computedAge = normalizeDateToAge(args.dateOfBirth);
    const isMinor = Boolean(
      args.isMinor ?? (computedAge !== null && computedAge < 18),
    );
    const confidentialityAge = confidentialityAgeForState(minorStateCode);
    const minorConfidentialityAge = isMinor ? confidentialityAge : undefined;
    const minorNeedsGuardianMediation = isMinor
      ? Boolean(
          args.minorNeedsGuardianMediation ??
          (computedAge !== null && computedAge < confidentialityAge),
        )
      : false;

    const patch = {
      ...args.encryptedFields,
      registrationStep: args.registrationStep,
      registrationCompletedAt: args.completed ? now : undefined,
      savedForLaterAt: args.savedForLater ? now : undefined,
      status: args.completed ? ("active" as const) : ("intake" as const),
      updatedAt: now,
      displayName: shouldReplaceDisplayName(existing?.displayName)
        ? buildMinorProfileDisplayName({
            preferredName: args.preferredName,
            firstName: args.firstName,
            lastName: args.lastName,
          })
        : (existing?.displayName ?? "Patient"),
      isMinor,
      minorStateCode,
      minorConfidentialityAge,
      minorNeedsGuardianMediation,
      hasClaimTransitionRule: isMinor
        ? Boolean(minorNeedsGuardianMediation)
        : undefined,
      minorCanClaimFromAge: isMinor ? minorConfidentialityAge : undefined,
      financialDecisionAuthority: args.financialDecisionAuthority,
      guardianConsentState: args.guardianConsentState,
      isGuardianManagedMinor:
        mode === "dependent"
          ? existing?.isGuardianManagedMinor
          : args.isGuardianManagedMinor,
      dateOfBirth: args.dateOfBirth,
      claimedByClerkUserId:
        args.completed && !isMinor ? undefined : existing?.claimedByClerkUserId,
      clinicianConfidentialityNotes: existing?.clinicianConfidentialityNotes,
    };

    await ctx.db.patch(patientId, patch);

    const activeGuardianships = await ctx.db
      .query("patientGuardianships")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect();

    const incoming = args.guardians ?? [];
    await Promise.all(
      activeGuardianships
        .filter(
          (record) =>
            !incoming.some(
              (g) => g.guardianClerkUserId === record.guardianClerkUserId,
            ),
        )
        .map((record) => ctx.db.delete(record._id)),
    );

    if (incoming.length) {
      await Promise.all(
        incoming.map((guardian) =>
          ctx.db.insert("patientGuardianships", {
            patientId,
            guardianClerkUserId: guardian.guardianClerkUserId,
            guardianName: guardian.guardianName,
            guardianEmail: guardian.guardianEmail,
            guardianPhone: guardian.guardianPhone,
            guardianRelationship: guardian.guardianRelationship,
            guardianRole: guardian.guardianRole,
            canMakeMedicalDecisions: guardian.canMakeMedicalDecisions,
            canMakeFinancialDecisions: guardian.canMakeFinancialDecisions,
            canReceiveClinicalCopy: guardian.canReceiveClinicalCopy,
            sharedCustody: guardian.sharedCustody,
            isVerified: true,
            createdAt: now,
            updatedAt: now,
          }),
        ),
      );
    }

    await audit(
      ctx,
      args.actorClerkUserId,
      "patient_registration.saved",
      patientId,
      {
        registrationStep: args.registrationStep,
        completed: args.completed,
        savedForLater: args.savedForLater,
        isMinor,
        isGuardianManagedMinor: patch.isGuardianManagedMinor,
        targetPatientId: args.targetPatientId,
        mode,
      },
    );

    return await getPatientById(ctx, patientId);
  },
});

export const listDependentsForGuardian = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("patientGuardianships")
      .withIndex("by_guardian", (q) =>
        q.eq("guardianClerkUserId", args.actorClerkUserId),
      )
      .collect();

    const patientIds = rows.map((row) => row.patientId);
    const seen = new Set<string>();
    const patients = [];

    for (const patientId of patientIds) {
      const key = patientId as string;
      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      const patient = await ctx.db.get(patientId);

      if (!patient) {
        continue;
      }

      const row = rows.find((r) => r.patientId === patientId);

      patients.push({
        ...patient,
        guardianRelationship: row?.guardianRole,
      });
    }

    return patients;
  },
});

export const listMinorDependents = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 25, 1), 200);

    return await ctx.db
      .query("patients")
      .withIndex("by_minor_flag", (q) => q.eq("isMinor", true))
      .order("desc")
      .take(limit);
  },
});

export const createGuardianManagedMinor = mutation({
  args: {
    actorClerkUserId: v.string(),
    encryptedFields: encryptedPatientPatch,
    stateOfResidence: v.optional(v.string()),
    dateOfBirth: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    preferredName: v.optional(v.string()),
    guardians: sharedGuardians,
    financialDecisionAuthority: v.union(
      v.literal("guardian"),
      v.literal("shared"),
      v.literal("patient"),
    ),
    claimsEarlyFromAge: v.optional(v.number()),
    clinicianConfidentialityNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const minorStateCode = args.stateOfResidence?.toUpperCase();
    const minorConfidentialityAge = confidentialityAgeForState(minorStateCode);
    const computedAge = normalizeDateToAge(args.dateOfBirth);
    const isMinor = computedAge === null ? true : computedAge < 18;
    const claimAge = args.claimsEarlyFromAge ?? minorConfidentialityAge;

    const patientId = await ctx.db.insert("patients", {
      clerkUserId: undefined,
      displayName: buildMinorProfileDisplayName({
        preferredName: args.preferredName,
        firstName: args.firstName,
        lastName: args.lastName,
      }),
      isMinor,
      minorStateCode,
      minorConfidentialityAge,
      minorNeedsGuardianMediation: true,
      hasClaimTransitionRule: true,
      minorCanClaimFromAge: claimAge,
      isGuardianManagedMinor: true,
      financialDecisionAuthority: args.financialDecisionAuthority,
      clinicianConfidentialityNotes: args.clinicianConfidentialityNotes,
      guardianConsentState: "pending",
      status: "intake",
      ...args.encryptedFields,
      dateOfBirth: args.dateOfBirth,
      registrationStep: 0,
      createdAt: now,
      updatedAt: now,
    });

    await Promise.all(
      args.guardians.map((guardian) =>
        ctx.db.insert("patientGuardianships", {
          patientId,
          guardianClerkUserId: guardian.guardianClerkUserId,
          guardianName: guardian.guardianName,
          guardianEmail: guardian.guardianEmail,
          guardianPhone: guardian.guardianPhone,
          guardianRelationship: guardian.guardianRelationship,
          guardianRole: guardian.guardianRole,
          canMakeMedicalDecisions: guardian.canMakeMedicalDecisions,
          canMakeFinancialDecisions: guardian.canMakeFinancialDecisions,
          canReceiveClinicalCopy: guardian.canReceiveClinicalCopy,
          sharedCustody: guardian.sharedCustody,
          isVerified: true,
          createdAt: now,
          updatedAt: now,
        }),
      ),
    );

    await audit(
      ctx,
      args.actorClerkUserId,
      "patient_minor.created",
      patientId,
      {
        patientId,
        guardianCount: args.guardians.length,
        minorCanClaimFromAge: claimAge,
      },
    );

    return patientId;
  },
});

export const issueMinorClaimToken = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    const context = await accessResolveContextForActor(
      ctx,
      args.actorClerkUserId,
      args.patientId,
    );

    if (!context.allowed || !context.patientId) {
      throw new Error("You do not have permission to manage this patient.");
    }

    const patient = await getPatientById(ctx, context.patientId);

    if (!patient?.isGuardianManagedMinor) {
      throw new Error("This patient is not currently managed by a guardian.");
    }

    const token = crypto.randomUUID();
    const expiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000;
    await ctx.db.patch(context.patientId, {
      minorClaimToken: token,
      minorClaimExpiresAt: expiresAt,
      updatedAt: Date.now(),
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "minor_claim_token.issued",
      context.patientId,
      {
        patientId: context.patientId,
        expiresAt,
        target: context.mode,
      },
    );

    return { token, expiresAt };
  },
});

export const claimMinorPatient = mutation({
  args: {
    token: v.string(),
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patient = await ctx.db
      .query("patients")
      .filter((q) => q.eq(q.field("minorClaimToken"), args.token))
      .unique();

    if (!patient) {
      throw new Error("Claim token is invalid.");
    }

    if (!patient.minorClaimExpiresAt || patient.minorClaimExpiresAt < now) {
      throw new Error("Claim link has expired.");
    }

    const actorContext = await accessResolveContextForActor(
      ctx,
      args.actorClerkUserId,
    );
    const actorPatientId = actorContext.patientId;

    if (!actorPatientId) {
      throw new Error(
        "A patient profile is required for minor claim. Please complete your own registration first.",
      );
    }

    const actorPatient = await ctx.db.get(actorPatientId);
    const actorAge = actorPatient?.dateOfBirth
      ? normalizeDateToAge(actorPatient.dateOfBirth)
      : null;
    const claimFrom = patient.minorCanClaimFromAge ?? 18;

    if (actorAge !== null && actorAge < claimFrom) {
      throw new Error(
        `You need to reach the claim age of ${claimFrom} to claim this profile.`,
      );
    }

    await ctx.db.patch(patient._id, {
      clerkUserId: args.actorClerkUserId,
      claimedByClerkUserId: args.actorClerkUserId,
      isGuardianManagedMinor: false,
      financialDecisionAuthority: "patient",
      minorClaimToken: undefined,
      minorClaimExpiresAt: undefined,
      isMinor: false,
      updatedAt: now,
      guardianConsentState:
        patient.guardianConsentState ?? "claimed_from_minor",
    });

    await audit(ctx, args.actorClerkUserId, "minor_claimed", patient._id, {
      patientId: patient._id,
      token: args.token,
      actorPatientId,
    });

    return patient._id;
  },
});

export const getByIdForStaff = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();

    if (!actor || actor.deletedAt) {
      return null;
    }

    if (actor.role === "patient") {
      return null;
    }

    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;

    if (actor.role === "therapist") {
      let therapist = null;
      if (actor.email) {
        therapist = await ctx.db
          .query("therapists")
          .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
          .unique();
      }

      const assignments = await ctx.db
        .query("therapistPatientAssignments")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .collect();
      const assigned = assignments.some(
        (assignment) =>
          assignment.active &&
          therapist !== null &&
          assignment.therapistId === therapist._id,
      );
      if (!assigned) return null;
    }

    return { patient };
  },
});
