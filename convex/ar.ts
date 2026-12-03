import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type ClaimStatus =
  | "draft"
  | "submitted"
  | "accepted_by_clearinghouse"
  | "rejected_by_clearinghouse"
  | "accepted_by_payer"
  | "rejected_by_payer"
  | "paid"
  | "denied";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function payerCategoryFromName(payerName: string | null) {
  const n = (payerName ?? "").toLowerCase();
  if (!n) return "unknown" as const;
  if (n.includes("medicaid") || n.includes("community") || n.includes("mco"))
    return "medicaid" as const;
  if (n.includes("medicare")) return "medicare" as const;
  if (n.includes("self") || n.includes("cash")) return "self_pay" as const;
  return "commercial" as const;
}

function bucketForDays(days: number) {
  if (days <= 30) return "0_30" as const;
  if (days <= 60) return "31_60" as const;
  if (days <= 90) return "61_90" as const;
  return "90_plus" as const;
}

async function sumPaymentsForCharge(ctx: QueryCtx, chargeId: Id<"charges">) {
  const rows = await ctx.db
    .query("chargePaymentPostings")
    .withIndex("by_charge", (q) => q.eq("chargeId", chargeId))
    .collect();
  return rows.reduce((s, r) => s + (r.paidCents ?? 0), 0);
}

async function computeOutstandingForClaim(
  ctx: QueryCtx,
  claim: { chargeIds: Id<"charges">[] },
) {
  let expected = 0;
  let paid = 0;
  for (const id of claim.chargeIds) {
    const charge = await ctx.db.get(id);
    if (!charge) continue;
    expected += charge.expectedReimbursementCents ?? 0;
    paid += await sumPaymentsForCharge(ctx, id);
  }
  return {
    expectedCents: expected,
    paidCents: paid,
    outstandingCents: Math.max(0, expected - paid),
  };
}

async function latestInsuranceForPatient(
  ctx: QueryCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientInsurance")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();

  rows.sort((a, b) => {
    if (a.coverageOrder !== b.coverageOrder) {
      return a.coverageOrder === "primary" ? -1 : 1;
    }
    return b.updatedAt - a.updatedAt;
  });

  return rows[0] ?? null;
}

async function latestEligibilityForPatient(
  ctx: QueryCtx,
  patientId: Id<"patients">,
) {
  return (
    await ctx.db
      .query("eligibilityChecks")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .order("desc")
      .take(1)
  )[0] ?? null;
}

async function buildArClaimRow(args: {
  ctx: QueryCtx;
  claim: {
    _id: Id<"claims">;
    status: string;
    externalClaimId?: string;
    payerName?: string;
    payerCategory?: string;
    payerSequence?: string;
    earliestDosUtcMs: number;
    chargeIds: Id<"charges">[];
  };
  daysInAr: number;
  amounts: {
    expectedCents: number;
    paidCents: number;
    outstandingCents: number;
  };
}) {
  const firstCharge = await args.ctx.db.get(args.claim.chargeIds[0]);
  const [patient, therapist] = firstCharge
    ? await Promise.all([
        args.ctx.db.get(firstCharge.patientId),
        args.ctx.db.get(firstCharge.therapistId),
      ])
    : [null, null];
  const [insurance, eligibility] = patient
    ? await Promise.all([
        latestInsuranceForPatient(args.ctx, patient._id),
        latestEligibilityForPatient(args.ctx, patient._id),
      ])
    : [null, null];

  return {
    claimId: args.claim._id,
    status: args.claim.status,
    externalClaimId: args.claim.externalClaimId ?? null,
    payerName: args.claim.payerName ?? "Unknown",
    payerCategory:
      args.claim.payerCategory ?? payerCategoryFromName(args.claim.payerName ?? null),
    payerSequence: args.claim.payerSequence ?? "primary",
    patientId: patient?._id ?? null,
    patientDisplayName: patient?.displayName ?? "Unknown patient",
    patientDateOfBirth: patient?.dateOfBirth ?? null,
    patientEmail: patient?.email ?? null,
    patientPhone: patient?.phone ?? null,
    encryptedPatientDateOfBirth: patient?.encryptedDateOfBirth ?? null,
    encryptedPatientEmail: patient?.encryptedEmail ?? null,
    encryptedPatientPhone: patient?.encryptedPhone ?? null,
    encryptedPatientAddressLine1: patient?.encryptedAddressLine1 ?? null,
    encryptedPatientAddressLine2: patient?.encryptedAddressLine2 ?? null,
    encryptedPatientCity: patient?.encryptedCity ?? null,
    encryptedPatientStateOfResidence:
      patient?.encryptedStateOfResidence ?? null,
    encryptedPatientPostalCode: patient?.encryptedPostalCode ?? null,
    patientStatus: patient?.status ?? null,
    patientIsMinor: patient?.isMinor ?? null,
    patientFinancialDecisionAuthority:
      patient?.financialDecisionAuthority ?? null,
    therapistDisplayName: therapist?.displayName ?? "Unknown therapist",
    earliestDosUtcMs: args.claim.earliestDosUtcMs,
    daysInAr: args.daysInAr,
    expectedCents: args.amounts.expectedCents,
    paidCents: args.amounts.paidCents,
    outstandingCents: args.amounts.outstandingCents,
    chargeCount: args.claim.chargeIds.length,
    insurance: insurance
      ? {
          coverageOrder: insurance.coverageOrder,
          coverageStatus: insurance.coverageStatus,
          eligibilityMockScenario: insurance.eligibilityMockScenario ?? null,
          confirmedAt: insurance.confirmedAt ?? null,
          hasMemberId: Boolean(insurance.encryptedMemberId),
          hasGroupNumber: Boolean(insurance.encryptedGroupNumber),
          hasPlanName: Boolean(insurance.encryptedPlanName),
          hasPayer: Boolean(insurance.encryptedPayer),
          encryptedMemberId: insurance.encryptedMemberId ?? null,
          encryptedGroupNumber: insurance.encryptedGroupNumber ?? null,
          encryptedPlanName: insurance.encryptedPlanName ?? null,
          encryptedPayer: insurance.encryptedPayer ?? null,
          ocrTextPreview: insurance.ocrTextPreview ?? null,
        }
      : null,
    eligibility: eligibility
      ? {
          status: eligibility.status,
          reasonCode: eligibility.reasonCode ?? null,
          reasonText: eligibility.reasonText ?? null,
          checkedAt: eligibility.checkedAt,
          copayCents: eligibility.copayCents ?? null,
          coverageEndDateIso: eligibility.coverageEndDateIso ?? null,
          medicaidRedeterminationDateIso:
            eligibility.medicaidRedeterminationDateIso ?? null,
        }
      : null,
  };
}

async function getOpenClaims(ctx: QueryCtx) {
  const openStatuses: ClaimStatus[] = [
    "submitted",
    "accepted_by_clearinghouse",
    "accepted_by_payer",
  ];
  const chunks = await Promise.all(
    openStatuses.map(
      async (st) =>
        await ctx.db
          .query("claims")
          .withIndex("by_status", (q) => q.eq("status", st).gte("updatedAt", 0))
          .take(1000),
    ),
  );
  return chunks.flat();
}

async function computeArSummary(ctx: QueryCtx, timelyFilingRiskDays: number) {
  const now = Date.now();
  const claims = await getOpenClaims(ctx);

  const byPayer: Record<
    string,
    {
      payerCategory: string;
      buckets: Record<string, { count: number; dollarsCents: number }>;
      timelyRiskCount: number;
    }
  > = {};
  const byPayerCategory: Record<
    string,
    { dollarsCents: number; count: number }
  > = {};
  const byTherapist: Record<string, { dollarsCents: number; count: number }> =
    {};

  let totalOutstanding = 0;
  const daysList: number[] = [];

  for (const claim of claims) {
    const daysInAr = Math.max(
      0,
      Math.floor((now - claim.earliestDosUtcMs) / (24 * 60 * 60 * 1000)),
    );
    const bucket = bucketForDays(daysInAr);
    const payer = claim.payerName ?? "Unknown";
    const payerCategory = (claim.payerCategory ??
      payerCategoryFromName(claim.payerName ?? null)) as string;

    const amounts = await computeOutstandingForClaim(ctx, {
      chargeIds: claim.chargeIds as Id<"charges">[],
    });
    if (amounts.outstandingCents <= 0) continue;

    totalOutstanding += amounts.outstandingCents;
    daysList.push(daysInAr);

    const row = (byPayer[payer] ??= {
      payerCategory,
      buckets: {
        "0_30": { count: 0, dollarsCents: 0 },
        "31_60": { count: 0, dollarsCents: 0 },
        "61_90": { count: 0, dollarsCents: 0 },
        "90_plus": { count: 0, dollarsCents: 0 },
      },
      timelyRiskCount: 0,
    });
    row.buckets[bucket].count += 1;
    row.buckets[bucket].dollarsCents += amounts.outstandingCents;
    if (daysInAr >= timelyFilingRiskDays) row.timelyRiskCount += 1;

    const cat = (byPayerCategory[payerCategory] ??= {
      dollarsCents: 0,
      count: 0,
    });
    cat.dollarsCents += amounts.outstandingCents;
    cat.count += 1;

    // Per-therapist
    for (const id of claim.chargeIds as Id<"charges">[]) {
      const charge = await ctx.db.get(id);
      if (!charge) continue;
      const tkey = String(charge.therapistId);
      const t = (byTherapist[tkey] ??= { dollarsCents: 0, count: 0 });
      // Split outstanding evenly across charges in the claim.
      const split = Math.round(
        amounts.outstandingCents / Math.max(1, claim.chargeIds.length),
      );
      t.dollarsCents += split;
      t.count += 1;
    }
  }

  const avgDaysInAr = daysList.length
    ? Math.round((daysList.reduce((s, d) => s + d, 0) / daysList.length) * 10) /
      10
    : 0;

  return {
    asOf: now,
    benchmarkDaysHealthy: 45,
    avgDaysInAr,
    totalOutstandingCents: totalOutstanding,
    timelyFilingRiskDays,
    byPayer,
    byPayerCategory,
    byTherapist,
  };
}

export const getSummary = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    timelyFilingRiskDays: v.optional(v.number()), // highlight claims older than this
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const effectiveRole = effectiveStaffRole(actor.role as AppRole, args.devRole);
    if (!isStaff(effectiveRole))
      throw new ConvexError("Not authorized.");

    const timelyRiskDays = Math.max(
      30,
      Math.min(365, Math.floor(args.timelyFilingRiskDays ?? 150)),
    );
    return await computeArSummary(ctx, timelyRiskDays);
  },
});

export const listClaimsForCell = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    payerName: v.string(),
    bucket: v.union(
      v.literal("0_30"),
      v.literal("31_60"),
      v.literal("61_90"),
      v.literal("90_plus"),
    ),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(actor.role as AppRole, args.devRole);
    if (!isStaff(effectiveRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const now = Date.now();
    const claims = await getOpenClaims(ctx);

    const filtered = [];

    for (const c of claims) {
      const payer = c.payerName ?? "Unknown";
      if (payer !== args.payerName) continue;

      const daysInAr = Math.max(
        0,
        Math.floor((now - c.earliestDosUtcMs) / (24 * 60 * 60 * 1000)),
      );
      const bucket = bucketForDays(daysInAr);
      if (bucket !== args.bucket) continue;

      const amounts = await computeOutstandingForClaim(ctx, {
        chargeIds: c.chargeIds as Id<"charges">[],
      });
      if (amounts.outstandingCents <= 0) continue;
      filtered.push(
        await buildArClaimRow({
          ctx,
          claim: {
            ...c,
            chargeIds: c.chargeIds as Id<"charges">[],
          },
          daysInAr,
          amounts,
        }),
      );
      if (filtered.length >= limit) break;
    }

    return filtered;
  },
});

export const listOpenClaimDetails = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(actor.role as AppRole, args.devRole);
    if (!isStaff(effectiveRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const now = Date.now();
    const claims = (await getOpenClaims(ctx)).sort(
      (a, b) => a.earliestDosUtcMs - b.earliestDosUtcMs,
    );
    const rows = [];

    for (const claim of claims) {
      const amounts = await computeOutstandingForClaim(ctx, {
        chargeIds: claim.chargeIds as Id<"charges">[],
      });
      if (amounts.outstandingCents <= 0) continue;

      const daysInAr = Math.max(
        0,
        Math.floor((now - claim.earliestDosUtcMs) / (24 * 60 * 60 * 1000)),
      );
      rows.push(
        await buildArClaimRow({
          ctx,
          claim: {
            ...claim,
            chargeIds: claim.chargeIds as Id<"charges">[],
          },
          daysInAr,
          amounts,
        }),
      );
      if (rows.length >= limit) break;
    }

    return rows;
  },
});

export const listTherapistTotals = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(actor.role as AppRole, args.devRole);
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const summary = await computeArSummary(ctx, 150);

    const rows = await Promise.all(
      Object.entries(summary.byTherapist).map(async ([therapistId, t]) => {
        const therapist = await ctx.db.get(therapistId as Id<"therapists">);
        return {
          therapistId,
          therapistName: therapist?.displayName ?? therapistId,
          dollarsCents: t.dollarsCents,
          count: t.count,
        };
      }),
    );

    return rows
      .sort((a, b) => b.dollarsCents - a.dollarsCents)
      .slice(0, limit);
  },
});

export const captureSnapshot = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const timelyRiskDays = 150;
    const snapshot = await computeArSummary(ctx, timelyRiskDays);
    const now = Date.now();
    const id = await ctx.db.insert("arSnapshots", {
      capturedAt: now,
      windowDays: 0,
      snapshotJson: JSON.stringify(snapshot),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    return { snapshotId: id };
  },
});

export const listSnapshots = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(actor.role as AppRole, args.devRole);
    if (!isStaff(effectiveRole))
      throw new ConvexError("Not authorized.");
    const limit = Math.max(1, Math.min(60, Math.floor(args.limit ?? 30)));
    return await ctx.db
      .query("arSnapshots")
      .withIndex("by_captured_at", (q) => q.gte("capturedAt", 0))
      .order("desc")
      .take(limit);
  },
});
