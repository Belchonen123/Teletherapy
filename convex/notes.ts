import { v } from "convex/values";

import { type Id } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";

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
