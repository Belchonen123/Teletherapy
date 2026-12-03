import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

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

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  if (!isStaff(user.role as AppRole)) return null;

  // Prefer explicit therapist row, otherwise email fallback.
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role: user.role as AppRole, therapistId: byClerk._id };

  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail)
      return { role: user.role as AppRole, therapistId: byEmail._id };
  }
  return { role: user.role as AppRole, therapistId: null };
}

export const getDayForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    dayIso: v.optional(v.string()), // YYYY-MM-DD in therapist timezone; defaults to today.
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId) return null;

    const therapist = await ctx.db.get(resolved.therapistId);
    if (!therapist) return null;

    const tz = therapist.timezone ?? "America/New_York";
    const dayLocal = args.dayIso
      ? DateTime.fromISO(args.dayIso, { zone: tz })
      : DateTime.now().setZone(tz);
    const startUtc = dayLocal.startOf("day").toUTC().toMillis();
    const endUtc = dayLocal.plus({ days: 1 }).startOf("day").toUTC().toMillis();

    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", resolved.therapistId),
      )
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .filter((q) => q.gte(q.field("startsAt"), startUtc))
      .filter((q) => q.lt(q.field("startsAt"), endUtc))
      .order("asc")
      .collect();

    const patientIds = Array.from(new Set(appts.map((a) => a.patientId)));
    const patients = await Promise.all(
      patientIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const patientById = new Map(
      patients.filter((p) => p.row).map((p) => [p.id, p.row!]),
    );

    // Notes (pending) for today; used in totals + side panel.
    const pendingNotes = await ctx.db
      .query("clinicalNotes")
      .withIndex("by_therapist_status", (q) =>
        q.eq("therapistId", resolved.therapistId),
      )
      .filter((q) => q.neq(q.field("status"), "signed"))
      .collect();
    const pendingByAppointmentId = new Map<string, number>();
    for (const note of pendingNotes) {
      if (!note.appointmentId) continue;
      const key = String(note.appointmentId);
      pendingByAppointmentId.set(
        key,
        (pendingByAppointmentId.get(key) ?? 0) + 1,
      );
    }

    type PredictionDoc = Doc<"appointmentNoShowPredictions">;
    const predictions: Array<PredictionDoc | null> = await Promise.all(
      appts.map(async (appointment) => {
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
        .filter((p): p is PredictionDoc => Boolean(p))
        .map((p) => [p.appointmentId, p]),
    );

    const totalSessions = appts.length;
    const billableMinutes = appts.reduce(
      (sum, a) =>
        sum +
        (a.durationMinutes ?? Math.round((a.endsAt - a.startsAt) / 60000)),
      0,
    );
    const pendingNotesCount = pendingNotes.length;

    const authIds = Array.from(
      new Set(appts.map((a) => a.authorizationId).filter(Boolean)),
    ) as Array<Id<"authorizations">>;
    const authRows = await Promise.all(
      authIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const authById = new Map(
      authRows.filter((a) => a.row).map((a) => [a.id, a.row!]),
    );

    async function getUnitsRemainingForAppointment(a: (typeof appts)[number]) {
      if (!a.authorizationId) return null;
      const auth = authById.get(a.authorizationId);
      if (!auth) return null;

      const dateIso = DateTime.fromMillis(a.startsAt, {
        zone: "utc",
      }).toISODate();
      if (!dateIso) return null;
      if (dateIso < auth.startDateIso || dateIso > auth.endDateIso) return null;
      if (auth.status !== "approved" && auth.status !== "partial_approved")
        return null;

      const cap =
        auth.status === "partial_approved" &&
        typeof auth.partialApprovedUnits === "number"
          ? auth.partialApprovedUnits
          : auth.authorizedUnits;

      const startUtc = DateTime.fromISO(auth.startDateIso, { zone: "utc" })
        .startOf("day")
        .toMillis();
      const endUtcExclusive = DateTime.fromISO(auth.endDateIso, { zone: "utc" })
        .plus({ days: 1 })
        .startOf("day")
        .toMillis();

      const used = await ctx.db
        .query("appointments")
        .withIndex("by_patient", (q) => q.eq("patientId", a.patientId))
        .filter((q) => q.gte(q.field("startsAt"), startUtc))
        .filter((q) => q.lt(q.field("startsAt"), endUtcExclusive))
        .filter((q) => q.eq(q.field("visitType"), a.visitType))
        .filter((q) => q.eq(q.field("authorizationId"), a.authorizationId))
        .filter((q) =>
          q.or(
            q.eq(q.field("status"), "scheduled"),
            q.eq(q.field("status"), "completed"),
          ),
        )
        .collect();

      const remaining = Math.max(0, cap - used.length);
      const daysToEnd = DateTime.fromISO(auth.endDateIso, { zone: "utc" }).diff(
        DateTime.fromISO(dateIso, { zone: "utc" }),
        "days",
      ).days;
      const expiringSoon = daysToEnd <= 14;

      return {
        cap,
        used: used.length,
        remaining,
        endDateIso: auth.endDateIso,
        expiringSoon,
      };
    }

    return {
      therapistId: resolved.therapistId,
      therapistDisplayName: therapist.displayName,
      therapistEmail: therapist.email,
      therapistCredentials: therapist.credentials ?? null,
      therapistTimezone: tz,
      dayIso: dayLocal.toISODate(),
      appointments: await Promise.all(
        appts.map(async (a) => {
          const p = patientById.get(a.patientId);
          const pred = predByApptId.get(a._id);
          const noShowProbability = pred ? pred.probability : null;
          const noShowRisk =
            typeof noShowProbability === "number" && noShowProbability >= 0.4
              ? "high"
              : "normal";
          const authUnits = await getUnitsRemainingForAppointment(a);
          return {
            appointmentId: a._id,
            patientId: a.patientId,
            patientDisplayName: patientDisplayName(p),
            patientDateOfBirth: p?.dateOfBirth ?? null,
            patientDemographicsMissing: patientDemographicsMissing(p),
            startsAt: a.startsAt,
            endsAt: a.endsAt,
            visitType: a.visitType,
            modality: a.modality ?? "telehealth",
            runningLateAt: a.runningLateAt ?? null,
            noShowProbability,
            noShowRisk,
            noShowRationale: pred ? pred.rationale : null,
            pendingNotesForAppointment:
              pendingByAppointmentId.get(String(a._id)) ?? 0,
            authorizationId: a.authorizationId ?? null,
            authorizationNumber: a.authorizationNumber ?? null,
            authorizationUnitsRemaining: authUnits?.remaining ?? null,
            authorizationExpiringSoon: authUnits?.expiringSoon ?? null,
            authorizationEndsOn: authUnits?.endDateIso ?? null,
          };
        }),
      ),
      totals: {
        totalSessions,
        billableMinutes,
        pendingNotesCount,
      },
    };
  },
});

export const getPrepForAppointment = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId) return null;

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;
    if (appt.therapistId !== resolved.therapistId) return null;

    const patient = await ctx.db.get(appt.patientId);
    if (!patient) return null;

    const notes = await ctx.db
      .query("clinicalNotes")
      .withIndex("by_therapist_status", (q) =>
        q.eq("therapistId", resolved.therapistId),
      )
      .filter((q) => q.eq(q.field("patientId"), appt.patientId))
      .order("desc")
      .take(5);

    const screenings = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .order("desc")
      .take(6);

    const stats = await ctx.db
      .query("patientAppointmentStats")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .unique();

    return {
      patientDisplayName: patientDisplayName(patient),
      patientDateOfBirth: patient.dateOfBirth ?? null,
      patientDemographicsMissing: patientDemographicsMissing(patient),
      stats: {
        noShowCount: stats?.noShowCount ?? 0,
        lateCancelCount: stats?.lateCancelCount ?? 0,
        sameDayRescheduleCount: stats?.sameDayRescheduleCount ?? 0,
        lastFiveOutcomes: stats?.lastFiveOutcomes ?? [],
      },
      latestScreenings: screenings.map((s) => ({
        type: s.screeningType,
        score: s.totalScore,
        severity: s.severity,
        completedAt: s.completedAt,
      })),
      recentNotes: notes.map((n) => ({
        noteId: n._id,
        appointmentId: n.appointmentId ?? null,
        status: n.status,
        dueAt: n.dueAt,
        sessionDate: n.sessionDate ?? null,
      })),
      recentMessages: [] as Array<{
        id: string;
        preview: string;
        createdAt: number;
      }>, // placeholder; messaging surface TBD
      treatmentGoals: [] as string[], // placeholder; goals surface TBD
    };
  },
});

export const rescheduleWithinDay = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    newStartUtcMs: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled")
      throw new ConvexError("Only scheduled appointments can be moved.");

    const durationMs = appt.endsAt - appt.startsAt;
    const newStart = Math.floor(args.newStartUtcMs);
    const newEnd = newStart + durationMs;

    // Conflict check for this therapist.
    const conflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", appt.therapistId))
      .filter((q) => q.lt(q.field("startsAt"), newEnd))
      .filter((q) => q.gt(q.field("endsAt"), newStart))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();
    const others = conflicts.filter((c) => c._id !== appt._id);
    if (others.length > 0) {
      throw new ConvexError("That time conflicts with another appointment.");
    }

    const now = Date.now();
    await ctx.db.patch(appt._id, {
      startsAt: newStart,
      endsAt: newEnd,
      updatedAt: now,
    });

    await ctx.db.insert("appointmentEvents", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "rescheduled",
      metadata: JSON.stringify({ from: appt.startsAt, to: newStart }),
      createdAt: now,
    });
  },
});

export const updateAppointmentFromDashboard = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    newStartUtcMs: v.number(),
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    runningLate: v.boolean(),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved) throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled") {
      throw new ConvexError("Only scheduled appointments can be edited.");
    }

    const canEdit =
      resolved.role === "admin" ||
      resolved.role === "supervisor" ||
      (resolved.role === "therapist" &&
        resolved.therapistId !== null &&
        resolved.therapistId === appt.therapistId);
    if (!canEdit) throw new ConvexError("Not authorized.");

    const durationMinutes = Math.max(
      15,
      Math.min(240, Math.floor(args.durationMinutes)),
    );
    const newStart = Math.floor(args.newStartUtcMs);
    const newEnd = newStart + durationMinutes * 60 * 1000;

    const conflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", appt.therapistId))
      .filter((q) => q.lt(q.field("startsAt"), newEnd))
      .filter((q) => q.gt(q.field("endsAt"), newStart))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();
    const others = conflicts.filter((conflict) => conflict._id !== appt._id);
    if (others.length > 0) {
      throw new ConvexError("That time conflicts with another appointment.");
    }

    const now = Date.now();
    await ctx.db.patch(appt._id, {
      startsAt: newStart,
      endsAt: newEnd,
      durationMinutes,
      visitType: args.visitType,
      modality: args.modality,
      runningLateAt: args.runningLate ? (appt.runningLateAt ?? now) : undefined,
      updatedAt: now,
    });

    await ctx.db.insert("appointmentEvents", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: newStart === appt.startsAt ? "kept" : "rescheduled",
      metadata: JSON.stringify({
        fromStart: appt.startsAt,
        toStart: newStart,
        fromVisitType: appt.visitType,
        toVisitType: args.visitType,
        fromModality: appt.modality ?? "telehealth",
        toModality: args.modality,
        runningLate: args.runningLate,
      }),
      createdAt: now,
    });
  },
});
