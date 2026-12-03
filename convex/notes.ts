import { ConvexError, v } from "convex/values";

import { type Id } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import {
  closeAgentEscalation,
  createAgentEscalation,
} from "./agentEscalationHelpers";

async function resolveTherapistIdForClerkUser(
  ctx: QueryCtx,
  clerkUserId: string,
): Promise<Id<"therapists"> | null> {
  const appUser = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  if (!appUser || appUser.role === "patient") {
    return null;
  }

  const email = appUser.email;

  if (!email) {
    return null;
  }

  const therapist = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();

  return therapist?._id ?? null;
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

export const getPendingForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const therapistId = await resolveTherapistIdForClerkUser(
      ctx,
      args.actorClerkUserId,
    );

    if (!therapistId) {
      return [];
    }

    const pending = await ctx.db
      .query("clinicalNotes")
      .withIndex("by_therapist_status", (q) => q.eq("therapistId", therapistId))
      .filter((q) => q.neq(q.field("status"), "signed"))
      .order("asc")
      .collect();

    const patientIds = Array.from(
      new Set(pending.map((note) => note.patientId)),
    );
    const patients = await Promise.all(
      patientIds.map(async (patientId) => ({
        patientId,
        patient: await ctx.db.get(patientId),
      })),
    );
    const patientById = new Map(
      patients
        .filter((row) => row.patient)
        .map((row) => [row.patientId, row.patient!]),
    );

    return pending.map((note) => {
      const patient = patientById.get(note.patientId);
      return {
        noteId: note._id,
        patientId: note.patientId,
        patientDisplayName: patient?.displayName ?? "Patient",
        appointmentId: note.appointmentId ?? null,
        status: note.status,
        dueAt: note.dueAt,
        sessionDate: note.sessionDate ?? null,
      };
    });
  },
});

export const flagOverdueForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt || actor.role === "patient") {
      throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    const cutoff = now - 72 * 60 * 60 * 1000;
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    const notes = await ctx.db
      .query("clinicalNotes")
      .filter((q) => q.neq(q.field("status"), "signed"))
      .filter((q) => q.lt(q.field("dueAt"), cutoff))
      .take(limit);

    let escalated = 0;
    for (const note of notes) {
      if (note.escalationId) continue;
      const escalationId = await createAgentEscalation(ctx, {
        workerSlug: "scribe",
        workflowKey: "note.overdue",
        entityType: "clinicalNote",
        entityId: String(note._id),
        riskClass: "compliance",
        urgency: "same_day",
        summary: "Clinical note overdue past 72 hours",
        evidenceJson: JSON.stringify({
          clinicalNoteId: String(note._id),
          patientId: String(note.patientId),
          therapistId: String(note.therapistId),
          appointmentId: note.appointmentId ? String(note.appointmentId) : null,
          status: note.status,
          dueAt: note.dueAt,
        }),
        recommendedAction:
          "Review the overdue note, complete signature workflow, or document why completion is delayed.",
        assignedRole: "supervisor",
        dueAt: now + 48 * 60 * 60 * 1000,
        sourceAlertRef: `clinicalNotes:${String(note._id)}`,
        createdAt: now,
      });
      await ctx.db.patch(note._id, {
        status: "overdue",
        escalationId,
        updatedAt: now,
      });
      escalated += 1;
    }

    return { scanned: notes.length, escalated };
  },
});

export const markSigned = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("clinicalNotes"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt || actor.role === "patient") {
      throw new ConvexError("Not authorized.");
    }

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Note not found.");
    const now = Date.now();
    await ctx.db.patch(note._id, {
      status: "signed",
      signedAt: now,
      updatedAt: now,
    });
    await closeAgentEscalation(ctx, {
      escalationId: note.escalationId,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: "Clinical note signed.",
      closedAt: now,
    });
    return { ok: true };
  },
});
