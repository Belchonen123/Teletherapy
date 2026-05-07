import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";

const coverageStatus = v.union(
  v.literal("insured"),
  v.literal("self_pay"),
  v.literal("sliding_scale"),
  v.literal("no_insurance"),
);

const coverageOrder = v.union(v.literal("primary"), v.literal("secondary"));

const encryptedInsuranceFields = v.object({
  encryptedMemberId: v.optional(v.string()),
  encryptedGroupNumber: v.optional(v.string()),
  encryptedPlanName: v.optional(v.string()),
  encryptedPayer: v.optional(v.string()),
});

async function findPatient(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function ensurePatient(ctx: MutationCtx, clerkUserId: string) {
  const patient = await findPatient(ctx, clerkUserId);

  if (patient) {
    return patient._id;
  }

  return await ctx.db.insert("patients", {
    clerkUserId,
    displayName: "Encrypted patient intake",
    status: "intake",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
}

async function findInsurance(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  order: "primary" | "secondary",
) {
  return await ctx.db
    .query("patientInsurance")
    .withIndex("by_coverage_order", (q) =>
      q.eq("clerkUserId", clerkUserId).eq("coverageOrder", order),
    )
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "patientInsurance",
    resourceId: actorId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const listMine = query({
  args: {
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const patient = await findPatient(ctx, args.clerkUserId);

    if (!patient) {
      return [];
    }

    return await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .collect();
  },
});

export const saveMine = mutation({
  args: {
    clerkUserId: v.string(),
    coverageStatus,
    coverageOrder,
    encryptedFields: encryptedInsuranceFields,
    frontStorageId: v.optional(v.id("_storage")),
    backStorageId: v.optional(v.id("_storage")),
    ocrTextPreview: v.optional(v.string()),
    confirmed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patientId = await ensurePatient(ctx, args.clerkUserId);
    const existing = await findInsurance(
      ctx,
      args.clerkUserId,
      args.coverageOrder,
    );
    const retentionPolicy =
      "Insurance card images and billing metadata are retained while needed for eligibility, claims, audit, legal, and payer requirements, then deleted or de-identified under the retention policy.";
    let frontFileAssetId = existing?.frontFileAssetId;
    let backFileAssetId = existing?.backFileAssetId;

    if (
      args.frontStorageId &&
      args.frontStorageId !== existing?.frontStorageId
    ) {
      frontFileAssetId = await ctx.db.insert("fileAssets", {
        ownerType: "patient",
        ownerId: patientId,
        storageId: args.frontStorageId,
        fileKind: "insurance_card",
        displayName: `${args.coverageOrder} insurance card front`,
        contentType: "image/jpeg",
        createdAt: now,
      });
    }

    if (args.backStorageId && args.backStorageId !== existing?.backStorageId) {
      backFileAssetId = await ctx.db.insert("fileAssets", {
        ownerType: "patient",
        ownerId: patientId,
        storageId: args.backStorageId,
        fileKind: "insurance_card",
        displayName: `${args.coverageOrder} insurance card back`,
        contentType: "image/jpeg",
        createdAt: now,
      });
    }

    const patch = {
      clerkUserId: args.clerkUserId,
      patientId,
      coverageStatus: args.coverageStatus,
      coverageOrder: args.coverageOrder,
      ...args.encryptedFields,
      frontStorageId: args.frontStorageId ?? existing?.frontStorageId,
      backStorageId: args.backStorageId ?? existing?.backStorageId,
      frontFileAssetId,
      backFileAssetId,
      ocrTextPreview: args.ocrTextPreview?.slice(0, 1200),
      confirmedAt: args.confirmed ? now : existing?.confirmedAt,
      retentionPolicy,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("patientInsurance", {
        ...patch,
        createdAt: now,
      });
    }

    await audit(ctx, args.clerkUserId, "patient_insurance.saved", {
      coverageStatus: args.coverageStatus,
      coverageOrder: args.coverageOrder,
      hasFrontImage: Boolean(patch.frontStorageId),
      hasBackImage: Boolean(patch.backStorageId),
      confirmed: args.confirmed,
    });

    return await findInsurance(ctx, args.clerkUserId, args.coverageOrder);
  },
});

export const getFileUrlForMine = query({
  args: {
    clerkUserId: v.string(),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const patient = await findPatient(ctx, args.clerkUserId);

    if (!patient) {
      return null;
    }

    const files = await ctx.db
      .query("fileAssets")
      .withIndex("by_owner", (q) =>
        q.eq("ownerType", "patient").eq("ownerId", patient._id),
      )
      .collect();
    const allowed = files.some((file) => file.storageId === args.storageId);

    if (!allowed) {
      return null;
    }

    return await ctx.storage.getUrl(args.storageId);
  },
});
