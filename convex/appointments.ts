import { v } from "convex/values";

import { type Id } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

function patientDisplayName(patient?: Doc<"patients"> | null) {
  const raw = patient?.displayName?.trim();
  if (raw && raw !== "Encrypted patient intake") {
    return raw;
  }
  if (patient?.dateOfBirth) {
    return `Patient DOB ${patient.dateOfBirth}`;
  }
  return "Patient demographics needed";
}

function patientDemographicsMissing(patient?: Doc<"patients"> | null) {
  const raw = patient?.displayName?.trim();
  return !raw || raw === "Encrypted patient intake";
}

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

    const patientStats = await Promise.all(
      patientIds.map(async (patientId) => ({
        patientId,
        stats: await ctx.db
          .query("patientAppointmentStats")
          .withIndex("by_patient", (q) => q.eq("patientId", patientId))
          .unique(),
      })),
    );
    const statsByPatientId = new Map(
      patientStats.map((row) => [row.patientId, row.stats]),
    );

    type PredictionDoc = Doc<"appointmentNoShowPredictions">;
    const predictions: Array<PredictionDoc | null> = await Promise.all(
      appointments.map(async (appointment) => {
        const rows = await ctx.db
          .query("appointmentNoShowPredictions")
          .withIndex("by_appointment", (q) =>
            q.eq("appointmentId", appointment._id),
          )
          .order("desc")
          .take(1);
        const pred = rows[0];
        if (!pred) return null;
        if (pred.expiresAt < Date.now()) return null;
        return pred;
      }),
    );
    const predByApptId = new Map<Id<"appointments">, PredictionDoc>(
      predictions
        .filter((pred): pred is PredictionDoc => Boolean(pred))
        .map((pred) => [pred.appointmentId, pred]),
    );

    return appointments.map((appointment) => {
      const patient = patientById.get(appointment.patientId);
      const stats = statsByPatientId.get(appointment.patientId);
      const lastFive = stats?.lastFiveOutcomes ?? [];
      const missed = lastFive.filter(
        (v) => v === "no_show" || v === "late_cancel",
      ).length;
      const pred = predByApptId.get(appointment._id);
      const noShowProbability: number | null = pred ? pred.probability : null;
      const noShowRisk =
        typeof noShowProbability === "number" && noShowProbability >= 0.4
          ? "high"
          : "normal";
      return {
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        patientDisplayName: patientDisplayName(patient),
        patientDateOfBirth: patient?.dateOfBirth ?? null,
        patientDemographicsMissing: patientDemographicsMissing(patient),
        scheduledStart: appointment.startsAt,
        scheduledEnd: appointment.endsAt,
        modality: appointment.modality ?? "telehealth",
        status: appointment.status,
        noShowCount: stats?.noShowCount ?? 0,
        lateCancelCount: stats?.lateCancelCount ?? 0,
        missedRecent: missed,
        missedRecentLabel:
          missed > 0
            ? `Missed ${missed} of last ${Math.max(1, lastFive.length)}`
            : "No recent misses",
        noShowProbability,
        noShowRisk,
        noShowRationale: pred ? pred.rationale : null,
      };
    });
  },
});

export const getUpcomingForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    daysAhead: v.optional(v.number()),
    includeToday: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const therapistId = await resolveTherapistIdForClerkUser(
      ctx,
      args.actorClerkUserId,
    );

    if (!therapistId) {
      return [];
    }

    const daysAhead = Math.min(Math.max(args.daysAhead ?? 7, 1), 60);
    // Always include from "now" forward to avoid timezone-boundary gaps
    // between the day cutoff and the start of "tomorrow." includeToday is
    // accepted for API stability but no longer trims server-side.
    void args.includeToday;
    const rangeStart = Date.now();
    const rangeEnd = rangeStart + daysAhead * 24 * 60 * 60 * 1000;

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .filter((q) => q.gte(q.field("startsAt"), rangeStart))
      .filter((q) => q.lt(q.field("startsAt"), rangeEnd))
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
        patientDisplayName: patientDisplayName(patient),
        patientDateOfBirth: patient?.dateOfBirth ?? null,
        patientDemographicsMissing: patientDemographicsMissing(patient),
        scheduledStart: appointment.startsAt,
        scheduledEnd: appointment.endsAt,
        modality: appointment.modality ?? "telehealth",
        status: appointment.status,
        visitType: appointment.visitType ?? "individual",
      };
    });
  },
});
