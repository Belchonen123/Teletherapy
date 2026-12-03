import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function pct(numerator: number, denominator: number) {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function avg(values: number[]) {
  if (!values.length) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function denialBucket(text?: string | null) {
  const normalized = (text ?? "").toLowerCase();
  if (normalized.includes("auth") || normalized.includes("197")) return "authorization";
  if (normalized.includes("eligib") || normalized.includes("member")) return "eligibility";
  if (normalized.includes("timely")) return "timely filing";
  if (normalized.includes("medical")) return "medical necessity";
  if (normalized.includes("coding") || normalized.includes("modifier")) return "coding";
  return "other";
}

export const getBillingReportsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(365, Math.floor(args.days ?? 90)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const [claims, payments, postings] = await Promise.all([
      ctx.db
        .query("claims")
        .withIndex("by_created_at", (q) => q.gte("createdAt", since))
        .collect(),
      ctx.db
        .query("eraClaimPayments")
        .withIndex("by_created_at", (q) => q.gte("createdAt", since))
        .collect(),
      ctx.db
        .query("chargePaymentPostings")
        .withIndex("by_posted_at", (q) => q.gte("postedAt", since))
        .collect(),
    ]);

    const chargeIds = Array.from(
      new Set(claims.flatMap((claim) => claim.chargeIds)),
    ) as Id<"charges">[];
    const charges = (
      await Promise.all(chargeIds.map(async (id) => await ctx.db.get(id)))
    ).filter((charge): charge is NonNullable<typeof charge> => charge !== null);

    const totalOutstandingCents = charges.reduce(
      (sum, charge) =>
        sum +
        Math.max(
          0,
          (charge.patientOwesCents ?? 0) -
            (charge.patientPaidCents ?? 0) -
            (charge.patientWriteOffCents ?? 0),
        ),
      0,
    );
    const totalPostedCents = postings.reduce((sum, posting) => sum + posting.paidCents, 0);
    const deniedClaims = claims.filter((claim) => claim.status === "denied");
    const rejectedClaims = claims.filter((claim) => claim.status.includes("rejected"));
    const acceptedFirstPass = claims.filter(
      (claim) =>
        !claim.previousClaimId &&
        (claim.status.includes("accepted") ||
          claim.status === "paid" ||
          claim.status === "denied"),
    );
    const primarySubmitted = claims.filter((claim) => !claim.previousClaimId);

    const payerMix: Record<string, { claims: number; paidCents: number }> = {};
    for (const claim of claims) {
      const payer = claim.payerName ?? claim.payerCategory ?? "Unknown";
      const bucket = (payerMix[payer] ??= { claims: 0, paidCents: 0 });
      bucket.claims += 1;
    }
    for (const payment of payments) {
      const payer = payment.payerName ?? "Unknown";
      const bucket = (payerMix[payer] ??= { claims: 0, paidCents: 0 });
      bucket.paidCents += payment.totalPaidCents;
    }

    const denialByPayer: Record<string, number> = {};
    const denialByReason: Record<string, number> = {};
    for (const claim of deniedClaims) {
      const payer = claim.payerName ?? claim.payerCategory ?? "Unknown";
      denialByPayer[payer] = (denialByPayer[payer] ?? 0) + 1;
      const reason = claim.denialCategory ?? denialBucket(`${claim.denialCodesJson ?? ""} ${claim.denialReasonText ?? ""}`);
      denialByReason[reason] = (denialByReason[reason] ?? 0) + 1;
    }

    const therapistChargeCents: Record<string, { count: number; expectedCents: number }> = {};
    for (const charge of charges) {
      const key = String(charge.therapistId);
      const bucket = (therapistChargeCents[key] ??= { count: 0, expectedCents: 0 });
      bucket.count += 1;
      bucket.expectedCents += charge.expectedReimbursementCents ?? 0;
    }
    const therapistIds = Object.keys(therapistChargeCents) as Array<Id<"therapists">>;
    const therapistRows = await Promise.all(
      therapistIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const therapistNames = new Map(
      therapistRows.map(({ id, row }) => [String(id), row?.displayName ?? String(id)]),
    );

    return {
      windowDays: days,
      summary: {
        claimCount: claims.length,
        chargeCount: charges.length,
        totalPostedCents,
        totalOutstandingCents,
        denialRatePct: pct(deniedClaims.length, claims.length),
        rejectionRatePct: pct(rejectedClaims.length, claims.length),
        firstPassAcceptancePct: pct(acceptedFirstPass.length, primarySubmitted.length),
        avgDaysDosToSubmit: avg(
          claims
            .map((claim) => claim.daysFromDosToSubmission)
            .filter((value): value is number => typeof value === "number"),
        ),
        avgDaysSubmitToPay: avg(
          payments
            .map((payment) => payment.submissionToPaymentDays)
            .filter((value): value is number => typeof value === "number"),
        ),
      },
      payerMix: Object.entries(payerMix)
        .map(([payer, row]) => ({ payer, ...row }))
        .sort((a, b) => b.claims - a.claims || b.paidCents - a.paidCents),
      denialByPayer: Object.entries(denialByPayer)
        .map(([payer, count]) => ({ payer, count }))
        .sort((a, b) => b.count - a.count),
      denialByReason: Object.entries(denialByReason)
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count),
      productivity: Object.entries(therapistChargeCents)
        .map(([therapistId, row]) => ({
          therapistId,
          therapistName: therapistNames.get(therapistId) ?? therapistId,
          ...row,
        }))
        .sort((a, b) => b.count - a.count),
    };
  },
});
