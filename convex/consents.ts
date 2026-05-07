import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";

const formType = v.union(
  v.literal("hipaa_acknowledgment"),
  v.literal("telehealth_informed_consent"),
  v.literal("release_of_information"),
  v.literal("financial_responsibility"),
);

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

async function findConsent(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  type:
    | "hipaa_acknowledgment"
    | "telehealth_informed_consent"
    | "release_of_information"
    | "financial_responsibility",
) {
  return await ctx.db
    .query("patientConsents")
    .withIndex("by_form_type", (q) =>
      q.eq("clerkUserId", clerkUserId).eq("formType", type),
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
    resourceType: "patientConsent",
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
      .query("patientConsents")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .collect();
  },
});

export const recordSigned = mutation({
  args: {
    clerkUserId: v.string(),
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
    const patientId = await ensurePatient(ctx, args.clerkUserId);
    const existing = await findConsent(ctx, args.clerkUserId, args.formType);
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
      clerkUserId: args.clerkUserId,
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

    await audit(ctx, args.clerkUserId, "patient_consent.signed", {
      formType: args.formType,
      formVersion: args.formVersion,
      hasPdf: true,
      emailDeliveryStatus: args.emailDeliveryStatus,
    });

    return await findConsent(ctx, args.clerkUserId, args.formType);
  },
});

export const recordSkipped = mutation({
  args: {
    clerkUserId: v.string(),
    formType,
    formVersion: v.string(),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patientId = await ensurePatient(ctx, args.clerkUserId);
    const existing = await findConsent(ctx, args.clerkUserId, args.formType);
    const patch = {
      clerkUserId: args.clerkUserId,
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

    await audit(ctx, args.clerkUserId, "patient_consent.skipped", {
      formType: args.formType,
      formVersion: args.formVersion,
      chartFlag: "signature_needed",
    });

    return await findConsent(ctx, args.clerkUserId, args.formType);
  },
});
