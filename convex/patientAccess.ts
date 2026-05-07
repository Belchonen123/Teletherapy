import { type Id } from "./_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "./_generated/server";

export type PatientMode = "self" | "dependent";

const minorConfidentialityByState: Record<string, number> = {
  AL: 16,
  AK: 16,
  AZ: 18,
  AR: 16,
  CA: 16,
  CO: 16,
  CT: 18,
  DE: 16,
  FL: 14,
  GA: 18,
  HI: 16,
  ID: 18,
  IL: 18,
  IN: 18,
  IA: 16,
  KS: 18,
  KY: 18,
  LA: 16,
  ME: 18,
  MD: 18,
  MA: 16,
  MI: 18,
  MN: 16,
  MS: 18,
  MO: 16,
  MT: 18,
  NE: 16,
  NV: 18,
  NH: 18,
  NJ: 16,
  NM: 18,
  NY: 18,
  NC: 18,
  ND: 16,
  OH: 18,
  OK: 18,
  OR: 16,
  PA: 18,
  RI: 18,
  SC: 18,
  SD: 18,
  TN: 18,
  TX: 16,
  UT: 16,
  VT: 18,
  VA: 18,
  WA: 16,
  WV: 16,
  WI: 18,
  WY: 18,
  DC: 18,
};

export function confidentialityAgeForState(stateCode?: string) {
  if (!stateCode) {
    return 18;
  }

  const normalized = stateCode.toUpperCase();

  return minorConfidentialityByState[normalized] ?? 18;
}

export async function findOwnedPatientByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

export async function resolveContextForActor(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  activePatientId?: Id<"patients">,
) {
  const actorPatient = await findOwnedPatientByClerkUserId(
    ctx,
    actorClerkUserId,
  );

  if (activePatientId) {
    const target = await ctx.db.get(activePatientId);

    if (!target) {
      return {
        allowed: false as const,
        mode: "self" as const,
        reason: "not_found",
      };
    }

    if (target.clerkUserId && target.clerkUserId === actorClerkUserId) {
      return {
        allowed: true,
        mode: "self" as const,
        patientId: target._id,
        patient: target,
      };
    }

    const relation = await ctx.db
      .query("patientGuardianships")
      .withIndex("by_patient_guardian", (q) =>
        q
          .eq("patientId", target._id)
          .eq("guardianClerkUserId", actorClerkUserId),
      )
      .unique();

    if (!relation) {
      return {
        allowed: false as const,
        mode: "self" as const,
        reason: "not_authorized_for_patient",
      };
    }

    return {
      allowed: true,
      mode: "dependent" as const,
      patientId: target._id,
      patient: target,
      guardianRelationship: relation.guardianRole,
      canMakeMedicalDecisions: relation.canMakeMedicalDecisions,
      canMakeFinancialDecisions: relation.canMakeFinancialDecisions,
      canReceiveClinicalCopy: relation.canReceiveClinicalCopy,
    };
  }

  if (actorPatient) {
    return {
      allowed: true,
      mode: "self" as const,
      patientId: actorPatient._id,
      patient: actorPatient,
    };
  }

  return {
    allowed: true,
    mode: "self" as const,
    patientId: undefined,
  };
}

export async function resolvePatientIdForActor(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  activePatientId?: Id<"patients">,
  options?: { createIfMissing?: boolean },
) {
  const context = await resolveContextForActor(
    ctx,
    actorClerkUserId,
    activePatientId,
  );

  if (context.allowed && context.patientId) {
    return {
      patientId: context.patientId,
      mode: context.mode,
      guardian:
        context.mode === "dependent"
          ? {
              canMakeMedicalDecisions: context.canMakeMedicalDecisions,
              canMakeFinancialDecisions: context.canMakeFinancialDecisions,
              canReceiveClinicalCopy: context.canReceiveClinicalCopy,
              guardianRole: context.guardianRelationship,
            }
          : null,
    };
  }

  if (context.mode !== "self") {
    throw new Error("You do not have access to this patient.");
  }

  if (!options?.createIfMissing) {
    throw new Error("No patient context available for this action.");
  }

  const now = Date.now();
  const db = ctx.db as MutationCtx["db"];
  const patientId = await db.insert("patients", {
    clerkUserId: actorClerkUserId,
    displayName: "Encrypted patient intake",
    status: "intake",
    createdAt: now,
    updatedAt: now,
  });

  return {
    patientId,
    mode: "self" as const,
    guardian: null,
  };
}
