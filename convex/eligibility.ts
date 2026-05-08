import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";

type EligibilityStatus =
  | "eligible"
  | "ineligible"
  | "prior_auth_required"
  | "secondary_only"
  | "error";

type EligibilityReasonCode =
  | "member_id_not_found"
  | "plan_terminated"
  | "requires_prior_auth"
  | "secondary_only"
  | "missing_insurance"
  | "clearinghouse_error";

type Trigger = "booking" | "previsit" | "insurance_update" | "manual";

const mockScenario = v.union(
  v.literal("auto"),
  v.literal("covered"),
  v.literal("denied_member_not_found"),
  v.literal("denied_plan_terminated"),
  v.literal("prior_auth_required"),
  v.literal("secondary_only"),
  v.literal("error"),
);

function suggestedNextSteps(reasonCode: EligibilityReasonCode | undefined) {
  switch (reasonCode) {
    case "member_id_not_found":
      return [
        "Verify member ID and payer details",
        "Ask patient to re-upload insurance card images",
        "Confirm patient name and DOB match the plan",
      ];
    case "plan_terminated":
      return [
        "Ask patient for updated insurance or self-pay option",
        "Check termination date and any grace period",
        "Confirm Medicaid redetermination status",
      ];
    case "requires_prior_auth":
      return [
        "Start prior authorization workflow",
        "Confirm required CPT/diagnosis for payer rules",
        "Document authorization number before billing",
      ];
    case "secondary_only":
      return [
        "Collect primary insurance and update coordination of benefits",
        "Confirm whether plan can be billed as primary for this patient",
      ];
    case "missing_insurance":
      return [
        "Collect insurance card or select self-pay path",
        "Confirm coverage order (primary vs secondary)",
      ];
    case "clearinghouse_error":
      return [
        "Retry eligibility check later",
        "If persistent, contact clearinghouse support",
        "Proceed with self-pay or hold scheduling per practice policy",
      ];
    default:
      return [];
  }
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

async function getActor(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function getPrimaryInsurance(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientInsurance")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
    .collect();

  rows.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  return rows[0] ?? null;
}

function computeExpiresAt(checkedAt: number) {
  return checkedAt + 24 * 60 * 60 * 1000;
}

function mockResponseForScenario(s: string) {
  const now = Date.now();
  const base = {
    checkedAt: now,
    expiresAt: computeExpiresAt(now),
    // Placeholder dates for "upcoming expiration" surfacing.
    coverageEndDateIso: undefined as string | undefined,
    medicaidRedeterminationDateIso: undefined as string | undefined,
    copayCents: undefined as number | undefined,
    reasonCode: undefined as EligibilityReasonCode | undefined,
    reasonText: undefined as string | undefined,
  };

  // Note: This is a placeholder "clearinghouse" integration. It intentionally avoids PHI.
  switch (s) {
    case "covered":
      return {
        ...base,
        status: "eligible" as const,
        reasonCode: undefined,
        reasonText: undefined,
        copayCents: 0,
      };
    case "denied_member_not_found":
      return {
        ...base,
        status: "ineligible" as const,
        reasonCode: "member_id_not_found" as const,
        reasonText: "Member ID not found for the selected payer.",
      };
    case "denied_plan_terminated":
      return {
        ...base,
        status: "ineligible" as const,
        reasonCode: "plan_terminated" as const,
        reasonText: "Coverage appears terminated.",
        coverageEndDateIso: "2026-05-01",
        medicaidRedeterminationDateIso: "2026-06-15",
      };
    case "prior_auth_required":
      return {
        ...base,
        status: "prior_auth_required" as const,
        reasonCode: "requires_prior_auth" as const,
        reasonText:
          "Prior authorization is required before services can be billed.",
      };
    case "secondary_only":
      return {
        ...base,
        status: "secondary_only" as const,
        reasonCode: "secondary_only" as const,
        reasonText: "Plan is secondary-only for this member.",
      };
    case "error":
      return {
        ...base,
        status: "error" as const,
        reasonCode: "clearinghouse_error" as const,
        reasonText: "Clearinghouse temporarily unavailable.",
      };
    case "auto":
    default:
      // Deterministic-ish: alternate based on current day.
      return new Date().getUTCDate() % 2 === 0
        ? {
            ...base,
            status: "eligible" as const,
            copayCents: 0,
          }
        : {
            ...base,
            status: "eligible" as const,
            copayCents: 2500,
          };
  }
}

async function insertEligibilityCheck(args: {
  ctx: MutationCtx;
  actorClerkUserId: string;
  patientId: Id<"patients">;
  trigger: Trigger;
  appointmentId?: Id<"appointments">;
  insuranceRecordId?: Id<"patientInsurance">;
  scenario: string;
}) {
  const startedAt = Date.now();
  const response = mockResponseForScenario(args.scenario);
  const durationMs = Math.max(1, Date.now() - startedAt);

  const checkId = await args.ctx.db.insert("eligibilityChecks", {
    patientId: args.patientId,
    clerkUserId: args.actorClerkUserId,
    appointmentId: args.appointmentId,
    insuranceRecordId: args.insuranceRecordId,
    clearinghouse: "mock",
    status: response.status as EligibilityStatus,
    reasonCode: response.reasonCode as EligibilityReasonCode | undefined,
    reasonText: response.reasonText,
    copayCents: response.copayCents,
    coverageEndDateIso: response.coverageEndDateIso,
    medicaidRedeterminationDateIso: response.medicaidRedeterminationDateIso,
    expiresAt: response.expiresAt,
    durationMs,
    responseJson: JSON.stringify({
      clearinghouse: "mock",
      trigger: args.trigger,
      status: response.status,
      reasonCode: response.reasonCode ?? null,
      reasonText: response.reasonText ?? null,
      copayCents: response.copayCents ?? null,
      coverageEndDateIso: response.coverageEndDateIso ?? null,
      medicaidRedeterminationDateIso:
        response.medicaidRedeterminationDateIso ?? null,
      checkedAt: response.checkedAt,
      expiresAt: response.expiresAt,
    }),
    checkedAt: response.checkedAt,
    createdAt: response.checkedAt,
  });

  await audit(
    args.ctx,
    args.actorClerkUserId,
    "eligibility.checked",
    "eligibilityCheck",
    checkId,
    {
      patientId: args.patientId,
      appointmentId: args.appointmentId ?? null,
      insuranceRecordId: args.insuranceRecordId ?? null,
      trigger: args.trigger,
      status: response.status,
      reasonCode: response.reasonCode ?? null,
      // Keep audit trail PHI-safe: no member IDs, no names, no DOB.
    },
  );

  return (await args.ctx.db.get(checkId))!;
}

export const getLatestForActor = query({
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
    if (!resolved.patientId) return null;

    const checks = await ctx.db
      .query("eligibilityChecks")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .order("desc")
      .take(1);

    return checks[0] ?? null;
  },
});

export const ensureFreshForBooking = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    if (!resolved.patientId) throw new ConvexError("No patient context found.");

    const insurance = await getPrimaryInsurance(ctx, resolved.patientId);
    const hasInsuredPrimary =
      insurance?.coverageStatus === "insured" && Boolean(insurance.confirmedAt);
    if (!hasInsuredPrimary) {
      // No eligibility needed for self-pay/no-insurance paths. Return null so UI can proceed.
      return null;
    }

    const latest = await ctx.db
      .query("eligibilityChecks")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .order("desc")
      .take(1);

    const existing = latest[0];
    const now = Date.now();
    if (existing && now <= existing.expiresAt) {
      return existing;
    }

    const scenario = insurance?.eligibilityMockScenario ?? "auto";
    return await insertEligibilityCheck({
      ctx,
      actorClerkUserId: args.actorClerkUserId,
      patientId: resolved.patientId,
      trigger: "booking",
      insuranceRecordId: insurance?._id,
      scenario,
    });
  },
});

export const recheckForPatient = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    trigger: v.optional(
      v.union(v.literal("insurance_update"), v.literal("manual")),
    ),
    scenario: v.optional(mockScenario),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    const insurance = await getPrimaryInsurance(ctx, args.patientId);
    const scenario =
      args.scenario ?? insurance?.eligibilityMockScenario ?? "auto";
    return await insertEligibilityCheck({
      ctx,
      actorClerkUserId: args.actorClerkUserId,
      patientId: args.patientId,
      trigger: args.trigger ?? "manual",
      insuranceRecordId: insurance?._id,
      scenario,
    });
  },
});

export const recheckForAppointment = mutation({
  args: {
    appointmentId: v.id("appointments"),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    const insurance = await getPrimaryInsurance(ctx, appt.patientId);
    if (
      !insurance ||
      insurance.coverageStatus !== "insured" ||
      !insurance.confirmedAt
    ) {
      return null;
    }

    const scenario = insurance.eligibilityMockScenario ?? "auto";
    return await insertEligibilityCheck({
      ctx,
      actorClerkUserId: "system",
      patientId: appt.patientId,
      appointmentId: appt._id,
      trigger: "previsit",
      insuranceRecordId: insurance._id,
      scenario,
    });
  },
});

export const listRecentFailuresForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (actor.role === "patient") return [];

    const days = Math.max(1, Math.min(30, Math.floor(args.days ?? 7)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const checks = await ctx.db
      .query("eligibilityChecks")
      .withIndex("by_checked_at", (q) => q.gte("checkedAt", since))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "ineligible"),
          q.eq(q.field("status"), "prior_auth_required"),
          q.eq(q.field("status"), "secondary_only"),
          q.eq(q.field("status"), "error"),
        ),
      )
      .order("desc")
      .take(100);

    // We intentionally return only non-PHI metadata. Patient linking happens in staff chart views.
    return checks.map((c) => ({
      _id: c._id,
      patientId: c.patientId,
      appointmentId: c.appointmentId ?? null,
      status: c.status as EligibilityStatus,
      reasonCode: c.reasonCode as EligibilityReasonCode | undefined,
      reasonText: c.reasonText ?? null,
      checkedAt: c.checkedAt,
      expiresAt: c.expiresAt,
      copayCents: c.copayCents ?? null,
      coverageEndDateIso: c.coverageEndDateIso ?? null,
      medicaidRedeterminationDateIso: c.medicaidRedeterminationDateIso ?? null,
      nextSteps: suggestedNextSteps(
        c.reasonCode as EligibilityReasonCode | undefined,
      ),
    }));
  },
});

export const opsMetricsSummary = query({
  args: {
    actorClerkUserId: v.string(),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (actor.role === "patient") return null;

    const days = Math.max(1, Math.min(30, Math.floor(args.days ?? 7)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const checks = await ctx.db
      .query("eligibilityChecks")
      .withIndex("by_checked_at", (q) => q.gte("checkedAt", since))
      .collect();

    const byStatus: Record<string, number> = {};
    const byReason: Record<string, number> = {};
    for (const c of checks) {
      byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
      if (c.reasonCode) {
        byReason[c.reasonCode] = (byReason[c.reasonCode] ?? 0) + 1;
      }
    }

    return {
      windowDays: days,
      total: checks.length,
      byStatus,
      byReason,
    };
  },
});
