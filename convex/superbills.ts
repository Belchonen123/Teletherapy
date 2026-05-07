import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";
function makeToken() {
  // Avoid Node crypto (Convex runtime); sufficient for opaque download tokens.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function normalizeDateIso(value: string) {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed))
    throw new ConvexError("Invalid date range.");
  return trimmed;
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  superbillId: Id<"superbills">,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "superbill",
    resourceId: String(superbillId),
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

export const listMine = query({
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
    if (!resolved.patientId) return [];
    return await ctx.db
      .query("superbills")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .order("desc")
      .take(50);
  },
});

export const createRequest = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    startDateIso: v.string(),
    endDateIso: v.string(),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    if (!resolved.patientId) throw new ConvexError("No patient context found.");

    const start = normalizeDateIso(args.startDateIso);
    const end = normalizeDateIso(args.endDateIso);
    if (end < start)
      throw new ConvexError("End date must be on or after start date.");

    const now = Date.now();
    const token = makeToken();
    const id = await ctx.db.insert("superbills", {
      patientId: resolved.patientId,
      clerkUserId: args.actorClerkUserId,
      startDateIso: start,
      endDateIso: end,
      status: "pending",
      token,
      pdfStorageId: undefined,
      fileAssetId: undefined,
      lastEmailedAt: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "superbill.requested", id, {
      startDateIso: start,
      endDateIso: end,
    });
    return { superbillId: id, token };
  },
});

export const attachPdf = mutation({
  args: {
    actorClerkUserId: v.string(),
    superbillId: v.id("superbills"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized.");

    const superbill = await ctx.db.get(args.superbillId);
    if (!superbill) throw new ConvexError("Superbill not found.");

    // Patient can attach only their own; staff can attach for any patient.
    if (
      actor.role === "patient" &&
      superbill.clerkUserId !== args.actorClerkUserId
    ) {
      throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    const fileAssetId = await ctx.db.insert("fileAssets", {
      ownerType: "patient",
      ownerId: String(superbill.patientId),
      storageId: args.storageId,
      fileKind: "superbill",
      displayName: `Superbill ${superbill.startDateIso} to ${superbill.endDateIso}`,
      contentType: "application/pdf",
      createdAt: now,
    });

    await ctx.db.patch(superbill._id, {
      status: "ready",
      pdfStorageId: args.storageId,
      fileAssetId,
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "superbill.ready", superbill._id, {
      fileAssetId,
    });
  },
});

export const markFailed = mutation({
  args: {
    actorClerkUserId: v.string(),
    superbillId: v.id("superbills"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const superbill = await ctx.db.get(args.superbillId);
    if (!superbill) return;
    const now = Date.now();
    await ctx.db.patch(superbill._id, { status: "failed", updatedAt: now });
    await audit(ctx, args.actorClerkUserId, "superbill.failed", superbill._id, {
      reason: args.reason.slice(0, 500),
    });
  },
});

export const getByTokenForActor = query({
  args: { actorClerkUserId: v.string(), token: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("superbills")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .take(1);
    const superbill = rows[0] ?? null;
    if (!superbill) return null;

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (
      actor.role === "patient" &&
      superbill.clerkUserId !== args.actorClerkUserId
    )
      return null;

    return superbill;
  },
});

export const trackDownload = mutation({
  args: { actorClerkUserId: v.string(), superbillId: v.id("superbills") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return;
    const superbill = await ctx.db.get(args.superbillId);
    if (!superbill) return;
    if (
      actor.role === "patient" &&
      superbill.clerkUserId !== args.actorClerkUserId
    )
      return;

    await ctx.db.insert("superbillDownloads", {
      superbillId: superbill._id,
      patientId: superbill.patientId,
      actorClerkUserId: args.actorClerkUserId,
      downloadedAt: Date.now(),
    });
  },
});

export const getPdfContextForGeneration = query({
  args: { actorClerkUserId: v.string(), superbillId: v.id("superbills") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const superbill = await ctx.db.get(args.superbillId);
    if (!superbill) return null;
    if (
      actor.role === "patient" &&
      superbill.clerkUserId !== args.actorClerkUserId
    )
      return null;

    // Pull signed notes in range (completed + signed requirement).
    const startMs = Date.parse(`${superbill.startDateIso}T00:00:00Z`);
    const endMs = Date.parse(`${superbill.endDateIso}T23:59:59Z`);
    const signedNotes = await ctx.db
      .query("clinicalNotes")
      .withIndex("by_patient", (q) => q.eq("patientId", superbill.patientId))
      .filter((q) => q.eq(q.field("status"), "signed"))
      .filter((q) => q.gte(q.field("sessionDate"), startMs))
      .filter((q) => q.lte(q.field("sessionDate"), endMs))
      .collect();

    const appointmentIds = Array.from(
      new Set(signedNotes.map((n) => n.appointmentId).filter(Boolean)),
    ) as Array<Id<"appointments">>;
    const charges = await Promise.all(
      appointmentIds.map(
        async (aid) =>
          await ctx.db
            .query("charges")
            .withIndex("by_appointment", (q) => q.eq("appointmentId", aid))
            .unique(),
      ),
    );
    const chargeRows = charges.filter(Boolean);

    const appts = await Promise.all(
      appointmentIds.map(async (id) => await ctx.db.get(id)),
    );
    const therapistIds = Array.from(
      new Set(appts.map((a) => a?.therapistId).filter(Boolean)),
    ) as Array<Id<"therapists">>;
    const therapists = await Promise.all(
      therapistIds.map(async (id) => await ctx.db.get(id)),
    );

    const patient = await ctx.db.get(superbill.patientId);

    return {
      superbill,
      patient,
      therapists,
      appointments: appts.filter(Boolean),
      charges: chargeRows,
    };
  },
});
