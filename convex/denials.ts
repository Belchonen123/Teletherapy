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

export const listDeniedClaims = query({
  args: {
    actorClerkUserId: v.string(),
    payerName: v.optional(v.string()),
    category: v.optional(
      v.union(
        v.literal("eligibility"),
        v.literal("auth"),
        v.literal("coding"),
        v.literal("documentation"),
        v.literal("medical_necessity"),
        v.literal("timely_filing"),
        v.literal("other"),
      ),
    ),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("claims")
      .withIndex("by_status", (q) =>
        q.eq("status", "denied").gte("updatedAt", 0),
      )
      .order("desc")
      .take(200);

    const filtered = rows
      .filter((c) =>
        args.payerName
          ? (c.payerName ?? "")
              .toLowerCase()
              .includes(args.payerName.toLowerCase())
          : true,
      )
      .filter((c) =>
        args.category ? c.denialCategory === args.category : true,
      )
      .slice(0, limit);

    // Preload charges/patient for summary UI.
    const chargeIds = Array.from(new Set(filtered.flatMap((c) => c.chargeIds)));
    const charges = await Promise.all(
      chargeIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const chargeById = new Map(
      charges.filter((c) => c.row).map((c) => [String(c.id), c.row!]),
    );

    const patientIds = Array.from(
      new Set(
        filtered
          .flatMap((c) =>
            c.chargeIds.map((id) => chargeById.get(String(id))?.patientId),
          )
          .filter((id): id is Id<"patients"> => Boolean(id)),
      ),
    );
    const patients = await Promise.all(
      patientIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const patientById = new Map(
      patients.filter((p) => p.row).map((p) => [String(p.id), p.row!]),
    );

    const now = Date.now();
    return filtered.map((c) => {
      const firstCharge = c.chargeIds.length
        ? chargeById.get(String(c.chargeIds[0]))
        : null;
      const patient = firstCharge
        ? patientById.get(String(firstCharge.patientId))
        : null;
      const dos = firstCharge?.dateOfServiceUtcMs ?? c.earliestDosUtcMs;
      const deniedAt = c.denialReceivedAt ?? c.updatedAt;
      const agingDays = Math.max(
        0,
        Math.floor((now - deniedAt) / (24 * 60 * 60 * 1000)),
      );
      const amountCents = c.chargeIds
        .map(
          (id) => chargeById.get(String(id))?.expectedReimbursementCents ?? 0,
        )
        .reduce((s, n) => s + n, 0);

      return {
        claimId: c._id,
        payerName: c.payerName ?? null,
        patientDisplayName:
          typeof (patient as { displayName?: unknown } | null)?.displayName ===
          "string"
            ? (patient as { displayName: string }).displayName
            : "Patient",
        dateOfServiceUtcMs: dos,
        deniedAt,
        agingDays,
        denialCategory: c.denialCategory ?? "other",
        denialReasonText: c.denialReasonText ?? null,
        denialCodesJson: c.denialCodesJson ?? null,
        amountCents,
        chargeCount: c.chargeIds.length,
      };
    });
  },
});

export const denialTrendsByPayer = query({
  args: { actorClerkUserId: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(365, Math.floor(args.days ?? 30)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const denials = await ctx.db
      .query("claims")
      .withIndex("by_status", (q) =>
        q.eq("status", "denied").gte("updatedAt", since),
      )
      .collect();

    const byPayer: Record<string, Record<string, number>> = {};
    for (const d of denials) {
      const payer = d.payerName ?? "Unknown";
      const cat = d.denialCategory ?? "other";
      byPayer[payer] ??= {};
      byPayer[payer]![cat] = (byPayer[payer]![cat] ?? 0) + 1;
    }

    return { windowDays: days, byPayer };
  },
});
