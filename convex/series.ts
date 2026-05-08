import { ConvexError, v } from "convex/values";

import { query } from "./_generated/server";
import { resolvePatientIdForActor } from "./patientAccess";

export const getSeriesSummaryForActor = query({
  args: {
    actorClerkUserId: v.string(),
    seriesId: v.string(),
  },
  handler: async (ctx, args) => {
    const series = await ctx.db
      .query("appointmentSeries")
      .withIndex("by_series_id", (q) => q.eq("seriesId", args.seriesId))
      .unique();
    if (!series) return null;

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      series.patientId,
    );
    if (!resolved.patientId) {
      throw new ConvexError("Not authorized.");
    }

    const therapist = await ctx.db.get(series.therapistId);
    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_series", (q) => q.eq("seriesId", args.seriesId))
      .order("asc")
      .collect();

    return {
      seriesId: series.seriesId,
      status: series.status,
      timezone: series.timezone,
      visitType: series.visitType,
      modality: series.modality,
      durationMinutes: series.durationMinutes,
      holidayPolicy: series.holidayPolicy,
      createdAt: series.createdAt,
      therapistId: series.therapistId,
      therapistDisplayName: therapist?.displayName ?? "Therapist",
      therapistEmail: therapist?.email ?? null,
      patientId: series.patientId,
      appointments: appointments.map((a) => ({
        appointmentId: a._id,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
        seriesIndex: a.seriesIndex ?? null,
      })),
    };
  },
});

export const listUpcomingForActor = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    horizonDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let resolved;
    try {
      resolved = await resolvePatientIdForActor(
        ctx,
        args.actorClerkUserId,
        args.targetPatientId,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "No patient context available for this action."
      ) {
        return { appointments: [], series: [] };
      }

      throw error;
    }
    if (!resolved.patientId) return { appointments: [], series: [] };

    const now = Date.now();
    const horizonDays = Math.min(
      180,
      Math.max(7, Math.floor(args.horizonDays ?? 60)),
    );
    const end = now + horizonDays * 24 * 60 * 60 * 1000;

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
      .filter((q) => q.gte(q.field("startsAt"), now))
      .filter((q) => q.lt(q.field("startsAt"), end))
      .order("asc")
      .collect();

    const seriesIds = Array.from(
      new Set(
        appointments
          .map((a) => a.seriesId)
          .filter((v): v is string => Boolean(v)),
      ),
    );
    const seriesRows = await Promise.all(
      seriesIds.map(async (seriesId) =>
        ctx.db
          .query("appointmentSeries")
          .withIndex("by_series_id", (q) => q.eq("seriesId", seriesId))
          .unique(),
      ),
    );
    const series = seriesRows.filter((row): row is NonNullable<typeof row> =>
      Boolean(row),
    );

    const therapists = await Promise.all(
      Array.from(new Set(appointments.map((a) => a.therapistId))).map(
        async (id) => ({ id, doc: await ctx.db.get(id) }),
      ),
    );
    const therapistById = new Map(
      therapists.filter((t) => t.doc).map((t) => [String(t.id), t.doc!]),
    );

    return {
      appointments: appointments.map((a) => ({
        appointmentId: a._id,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
        visitType: a.visitType,
        modality: a.modality ?? "telehealth",
        seriesId: a.seriesId ?? null,
        seriesIndex: a.seriesIndex ?? null,
        therapistId: a.therapistId,
        therapistDisplayName:
          therapistById.get(String(a.therapistId))?.displayName ?? "Therapist",
      })),
      series: series.map((s) => ({
        seriesId: s.seriesId,
        status: s.status,
        weeks: s.weeks,
        timezone: s.timezone,
        timeLocal: s.timeLocal,
        weekday: s.weekday,
        visitType: s.visitType,
        modality: s.modality,
        holidayPolicy: s.holidayPolicy,
      })),
    };
  },
});
