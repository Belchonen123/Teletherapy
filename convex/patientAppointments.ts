import { ConvexError, v } from "convex/values";

import { query } from "./_generated/server";
import { resolvePatientIdForActor } from "./patientAccess";

export const getByIdForActor = query({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      appt.patientId,
    );
    if (!resolved.patientId) {
      throw new ConvexError("Not authorized.");
    }

    if (resolved.patientId !== appt.patientId) {
      throw new ConvexError("Not authorized.");
    }

    const therapist = await ctx.db.get(appt.therapistId);
    const patientSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();

    return {
      _id: appt._id,
      therapistId: appt.therapistId,
      patientId: appt.patientId,
      startsAt: appt.startsAt,
      endsAt: appt.endsAt,
      visitType: appt.visitType,
      modality: appt.modality ?? "telehealth",
      durationMinutes: appt.durationMinutes ?? null,
      copayCents: appt.copayCents,
      patientTimezone: patientSettings?.timezone,
      therapistDisplayName: therapist?.displayName ?? "Therapist",
    };
  },
});
