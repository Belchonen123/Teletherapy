import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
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
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

type Tier = { householdSize: number; maxIncomeCents: number; feeCents: number };

function defaultTiers(): Tier[] {
  // Simple starter tiers, meant for demo/testing. Real tiers will be configured per clinic/grant.
  // Amounts are annual income in cents.
  return [
    { householdSize: 1, maxIncomeCents: 20_000_00, feeCents: 2_000 },
    { householdSize: 1, maxIncomeCents: 35_000_00, feeCents: 4_000 },
    { householdSize: 1, maxIncomeCents: 50_000_00, feeCents: 7_500 },
    { householdSize: 1, maxIncomeCents: 999_999_99_00, feeCents: 12_000 },

    { householdSize: 2, maxIncomeCents: 28_000_00, feeCents: 2_000 },
    { householdSize: 2, maxIncomeCents: 45_000_00, feeCents: 4_000 },
    { householdSize: 2, maxIncomeCents: 65_000_00, feeCents: 7_500 },
    { householdSize: 2, maxIncomeCents: 999_999_99_00, feeCents: 12_000 },

    { householdSize: 3, maxIncomeCents: 35_000_00, feeCents: 2_000 },
    { householdSize: 3, maxIncomeCents: 55_000_00, feeCents: 4_000 },
    { householdSize: 3, maxIncomeCents: 78_000_00, feeCents: 7_500 },
    { householdSize: 3, maxIncomeCents: 999_999_99_00, feeCents: 12_000 },

    { householdSize: 4, maxIncomeCents: 42_000_00, feeCents: 2_000 },
    { householdSize: 4, maxIncomeCents: 65_000_00, feeCents: 4_000 },
    { householdSize: 4, maxIncomeCents: 92_000_00, feeCents: 7_500 },
    { householdSize: 4, maxIncomeCents: 999_999_99_00, feeCents: 12_000 },
  ];
}

async function getTiers(ctx: QueryCtx | MutationCtx) {
  const row = await ctx.db
    .query("slidingScaleTiers")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  if (!row) return defaultTiers();
  try {
    const parsed = JSON.parse(row.tiersJson) as Tier[];
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // ignore
  }
  return defaultTiers();
}

function calculateFeeCents(args: {
  tiers: Tier[];
  householdSize: number;
  annualIncomeCents: number;
}) {
  const size = Math.max(1, Math.min(12, Math.floor(args.householdSize)));
  const income = Math.max(0, Math.floor(args.annualIncomeCents));
  const candidates = args.tiers
    .filter((t) => t.householdSize === size)
    .sort((a, b) => a.maxIncomeCents - b.maxIncomeCents);
  const use = candidates.length
    ? candidates
    : args.tiers
        .filter((t) => t.householdSize === 1)
        .sort((a, b) => a.maxIncomeCents - b.maxIncomeCents);
  const tier =
    use.find((t) => income <= t.maxIncomeCents) ?? use[use.length - 1];
  return tier ? tier.feeCents : 12_000;
}

export const getMyProfile = query({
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
    const row = await ctx.db
      .query("slidingScaleProfiles")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", resolved.patientId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);
    return row[0] ?? null;
  },
});

export const upsertMyProfile = mutation({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    householdSize: v.number(),
    annualIncomeCents: v.number(),
    incomeDocStorageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    if (!resolved.patientId) throw new ConvexError("No patient context found.");

    const now = Date.now();
    const existing = await ctx.db
      .query("slidingScaleProfiles")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", resolved.patientId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);
    const prev = existing[0] ?? null;

    const fileAssetIds: Array<Id<"fileAssets">> = prev?.incomeDocFileAssetIds
      ? [...prev.incomeDocFileAssetIds]
      : [];
    for (const storageId of args.incomeDocStorageIds) {
      const fileAssetId = await ctx.db.insert("fileAssets", {
        ownerType: "patient",
        ownerId: String(resolved.patientId),
        storageId,
        fileKind: "income_document",
        displayName: "Income documentation",
        contentType: "application/pdf",
        createdAt: now,
      });
      fileAssetIds.push(fileAssetId);
    }

    const householdSize = Math.max(
      1,
      Math.min(12, Math.floor(args.householdSize)),
    );
    const annualIncomeCents = Math.max(0, Math.floor(args.annualIncomeCents));

    const profile = {
      patientId: resolved.patientId,
      clerkUserId: args.clerkUserId,
      householdSize,
      annualIncomeCents,
      incomeDocFileAssetIds: fileAssetIds.slice(0, 5),
      verificationStatus: fileAssetIds.length
        ? ("pending_review" as const)
        : ("not_provided" as const),
      verifiedAt: prev?.verifiedAt,
      recertDueAt: now + 365 * 24 * 60 * 60 * 1000,
      staffOverrideFeeCents: prev?.staffOverrideFeeCents,
      staffOverrideReason: prev?.staffOverrideReason,
      staffOverrideByClerkUserId: prev?.staffOverrideByClerkUserId,
      updatedAt: now,
      createdAt: prev?.createdAt ?? now,
    };

    const id = prev
      ? await (async () => {
          await ctx.db.patch(prev._id, profile);
          return prev._id;
        })()
      : await ctx.db.insert("slidingScaleProfiles", profile);

    await audit(
      ctx,
      args.clerkUserId,
      "sliding_scale.updated",
      "slidingScaleProfile",
      String(id),
      {
        householdSize,
        annualIncomeCents,
        hasDocs: fileAssetIds.length > 0,
        contextMode: resolved.mode,
      },
    );

    return await ctx.db.get(id);
  },
});

export const getFeeForBooking = query({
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

    const insurance = await getPrimaryInsurance(ctx, resolved.patientId);

    if (!insurance) return null;
    if (
      insurance.coverageStatus !== "sliding_scale" &&
      insurance.coverageStatus !== "self_pay"
    )
      return null;

    if (insurance.coverageStatus === "self_pay") {
      return { feeCents: 12_000, mode: "self_pay" as const };
    }

    const profile = await ctx.db
      .query("slidingScaleProfiles")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", resolved.patientId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);
    const row = profile[0] ?? null;
    if (!row) {
      return {
        feeCents: 12_000,
        mode: "sliding_scale_missing_profile" as const,
      };
    }

    if (typeof row.staffOverrideFeeCents === "number") {
      return {
        feeCents: Math.max(0, Math.floor(row.staffOverrideFeeCents)),
        mode: "override" as const,
      };
    }

    const tiers = await getTiers(ctx);
    const fee = calculateFeeCents({
      tiers,
      householdSize: row.householdSize,
      annualIncomeCents: row.annualIncomeCents,
    });
    return { feeCents: fee, mode: "sliding_scale" as const };
  },
});

export const staffOverrideFee = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    feeCents: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const row = await ctx.db
      .query("slidingScaleProfiles")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", args.patientId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);
    const existing = row[0];
    if (!existing) throw new ConvexError("Sliding scale profile not found.");

    const now = Date.now();
    await ctx.db.patch(existing._id, {
      staffOverrideFeeCents: Math.max(0, Math.floor(args.feeCents)),
      staffOverrideReason: args.reason.slice(0, 500),
      staffOverrideByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "sliding_scale.override",
      "slidingScaleProfile",
      String(existing._id),
      {
        feeCents: args.feeCents,
      },
    );
  },
});

export const listStaleForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    daysStale: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const staleDays = Math.max(
      30,
      Math.min(730, Math.floor(args.daysStale ?? 365)),
    );
    const cutoff = Date.now() - staleDays * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("slidingScaleProfiles")
      .withIndex("by_status_recert", (q) =>
        q.eq("verificationStatus", "verified").gte("recertDueAt", 0),
      )
      .collect();

    const stale = rows.filter(
      (r) =>
        (r.verifiedAt ?? r.createdAt) < cutoff ||
        (r.recertDueAt ?? 0) < Date.now(),
    );
    stale.sort((a, b) => (a.recertDueAt ?? 0) - (b.recertDueAt ?? 0));
    return stale.slice(0, limit);
  },
});
