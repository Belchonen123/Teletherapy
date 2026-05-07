import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { type Id } from "./_generated/dataModel";
import { v } from "convex/values";

import { resolvePatientIdForActor } from "./patientAccess";

const formType = v.union(
  v.literal("hipaa_acknowledgment"),
  v.literal("telehealth_informed_consent"),
  v.literal("release_of_information"),
  v.literal("financial_responsibility"),
  v.literal("guardian_consent"),
);

type ConsentFormType =
  | "hipaa_acknowledgment"
  | "telehealth_informed_consent"
  | "release_of_information"
  | "financial_responsibility"
  | "guardian_consent";

async function resolvePatientId(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  targetPatientId?: Id<"patients">,
) {
  const resolved = await resolvePatientIdForActor(
    ctx,
    actorClerkUserId,
    targetPatientId,
    { createIfMissing: true },
  );

  if (!resolved.patientId) {
    throw new Error("No patient context found.");
  }

  return resolved;
}

async function findConsent(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
  type: ConsentFormType,
) {
  return await ctx.db
    .query("patientConsents")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .filter((q) => q.eq(q.field("formType"), type))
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
    resourceType: "patientConsent",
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
    const patient = await resolvePatientId(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    return await ctx.db
      .query("patientConsents")
      .withIndex("by_patient", (q) => q.eq("patientId", patient.patientId))
      .collect();
  },
});

export const recordSigned = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    formType,
    formVersion: v.string(),
    title: v.string(),
    pdfStorageId: v.id("_storage"),
    signedName: v.string(),
    signedAt: v.number(),
    ipAddress: v.string(),
    emailDeliveryStatus: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    emailDeliveryError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patient = await resolvePatientId(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );
    const patientId = patient.patientId;
    const existing = await findConsent(ctx, patientId, args.formType);
    const fileAssetId = await ctx.db.insert("fileAssets", {
      ownerType: "patient",
      ownerId: patientId,
      storageId: args.pdfStorageId,
      fileKind: "signed_consent",
      displayName: `${args.title} ${args.formVersion}`,
      contentType: "application/pdf",
      createdAt: now,
    });
    const patch = {
      clerkUserId: args.actorClerkUserId,
      patientId,
      formType: args.formType,
      formVersion: args.formVersion,
      title: args.title,
      status: "signed" as const,
      pdfStorageId: args.pdfStorageId,
      fileAssetId,
      signedName: args.signedName,
      signedAt: args.signedAt,
      skippedAt: undefined,
      ipAddress: args.ipAddress,
      emailDeliveryStatus: args.emailDeliveryStatus,
      emailDeliveryError: args.emailDeliveryError,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("patientConsents", {
        ...patch,
        createdAt: now,
      });
    }

    await audit(ctx, args.actorClerkUserId, "patient_consent.signed", {
      formType: args.formType,
      formVersion: args.formVersion,
      hasPdf: true,
      emailDeliveryStatus: args.emailDeliveryStatus,
      targetPatientId: patientId,
      contextMode: patient.mode,
      actorClerkUserId: args.actorClerkUserId,
    });

    return await findConsent(ctx, patientId, args.formType);
  },
});

export const recordSkipped = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    formType,
    formVersion: v.string(),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patient = await resolvePatientId(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );
    const patientId = patient.patientId;
    const existing = await findConsent(ctx, patientId, args.formType);
    const patch = {
      clerkUserId: args.actorClerkUserId,
      patientId,
      formType: args.formType,
      formVersion: args.formVersion,
      title: args.title,
      status: "skipped" as const,
      skippedAt: now,
      emailDeliveryStatus: "skipped" as const,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("patientConsents", {
        ...patch,
        createdAt: now,
      });
    }

    await audit(ctx, args.actorClerkUserId, "patient_consent.skipped", {
      formType: args.formType,
      formVersion: args.formVersion,
      chartFlag: "signature_needed",
      targetPatientId: patientId,
      contextMode: patient.mode,
      actorClerkUserId: args.actorClerkUserId,
    });

    return await findConsent(ctx, patientId, args.formType);
  },
});
