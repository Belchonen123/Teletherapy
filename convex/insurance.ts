import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { type Id } from "./_generated/dataModel";
import { v } from "convex/values";

import { resolvePatientIdForActor } from "./patientAccess";
import { api } from "./_generated/api";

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

async function getPatientById(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  return await ctx.db.get(patientId);
}

async function findInsurance(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
  order: "primary" | "secondary",
) {
  const rows = await ctx.db
    .query("patientInsurance")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .filter((q) => q.eq(q.field("coverageOrder"), order))
    .collect();

  rows.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  return rows[0] ?? null;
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
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const { patientId } = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    if (!patientId) {
      return [];
    }

    return await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect();
  },
});

export const saveMine = mutation({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    coverageStatus,
    coverageOrder,
    eligibilityMockScenario: v.optional(
      v.union(
        v.literal("auto"),
        v.literal("covered"),
        v.literal("denied_member_not_found"),
        v.literal("denied_plan_terminated"),
        v.literal("prior_auth_required"),
        v.literal("secondary_only"),
        v.literal("error"),
      ),
    ),
    encryptedFields: encryptedInsuranceFields,
    frontStorageId: v.optional(v.id("_storage")),
    backStorageId: v.optional(v.id("_storage")),
    ocrTextPreview: v.optional(v.string()),
    confirmed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );

    if (!resolved.patientId) {
      throw new Error("No patient context found.");
    }

    const patient = await getPatientById(ctx, resolved.patientId);

    if (!patient) {
      throw new Error("Patient profile could not be loaded.");
    }

    const patientId = resolved.patientId;
    const existing = await findInsurance(
      ctx,
      resolved.patientId,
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
      clerkUserId: patient.clerkUserId ?? args.clerkUserId,
      patientId,
      coverageStatus: args.coverageStatus,
      coverageOrder: args.coverageOrder,
      eligibilityMockScenario:
        args.eligibilityMockScenario ??
        existing?.eligibilityMockScenario ??
        "auto",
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
      targetPatientId: resolved.patientId,
      contextMode: resolved.mode,
      coverageStatus: args.coverageStatus,
      coverageOrder: args.coverageOrder,
      hasFrontImage: Boolean(patch.frontStorageId),
      hasBackImage: Boolean(patch.backStorageId),
      confirmed: args.confirmed,
    });

    // Insurance changes can impact eligibility immediately. We queue a re-check so staff can see it.
    if (
      args.coverageOrder === "primary" &&
      args.coverageStatus === "insured" &&
      args.confirmed
    ) {
      await ctx.scheduler.runAfter(0, api.eligibility.recheckForPatient, {
        actorClerkUserId: args.clerkUserId,
        patientId,
        trigger: "insurance_update",
      });
    }

    return await findInsurance(ctx, patientId, args.coverageOrder);
  },
});

export const getFileUrlForMine = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const { patientId } = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    if (!patientId) {
      return null;
    }

    const files = await ctx.db
      .query("fileAssets")
      .withIndex("by_owner", (q) =>
        q.eq("ownerType", "patient").eq("ownerId", patientId),
      )
      .collect();
    const allowed = files.some((file) => file.storageId === args.storageId);

    if (!allowed) {
      return null;
    }

    return await ctx.storage.getUrl(args.storageId);
  },
});
