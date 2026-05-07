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

  if (!appUser) {
    return null;
  }

  if (appUser.role === "patient") {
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

function startOfLocalDayEpochMs(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

export const getTodayForTherapist = query({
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

    const now = new Date();
    const dayStart = startOfLocalDayEpochMs(now);
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .filter((q) => q.gte(q.field("startsAt"), dayStart))
      .filter((q) => q.lt(q.field("startsAt"), dayEnd))
      .order("asc")
      .collect();

    const patientIds = Array.from(
      new Set(appointments.map((appointment) => appointment.patientId)),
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

    return appointments.map((appointment) => {
      const patient = patientById.get(appointment.patientId);
      return {
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        patientDisplayName: patient?.displayName ?? "Patient",
        scheduledStart: appointment.startsAt,
        scheduledEnd: appointment.endsAt,
        modality: appointment.modality ?? "telehealth",
        status: appointment.status,
      };
    });
  },
});
