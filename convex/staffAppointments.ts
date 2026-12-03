import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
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

async function getAppUser(ctx: QueryCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(ctx: QueryCtx, clerkUserId: string) {
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;

  const appUser = await getAppUser(ctx, clerkUserId);
  if (appUser?.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail) return byEmail._id;
  }
  return null;
}

export const getByIdForStaff = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const role = actor.role as string;
    const staff =
      role === "therapist" || role === "supervisor" || role === "admin";
    if (!staff) throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    if (role === "therapist") {
      const therapistId = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!therapistId || therapistId !== appt.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const therapist = await ctx.db.get(appt.therapistId);
    const patient = await ctx.db.get(appt.patientId);

    return {
      _id: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      startsAt: appt.startsAt,
      endsAt: appt.endsAt,
      durationMinutes:
        appt.durationMinutes ??
        Math.max(15, Math.round((appt.endsAt - appt.startsAt) / 60000)),
      modality: appt.modality ?? "telehealth",
      visitType: appt.visitType,
      status: appt.status,
      patientDisplayName: patientDisplayName(patient),
      therapistDisplayName: therapist?.displayName ?? "Therapist",
    };
  },
});

export const listForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];

    const role = actor.role as string;
    const staff =
      role === "therapist" || role === "supervisor" || role === "admin";
    if (!staff) throw new ConvexError("Not authorized.");

    let therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );

    if (!therapistId && (role === "supervisor" || role === "admin")) {
      const firstTherapist = (await ctx.db.query("therapists").take(1))[0];
      therapistId = firstTherapist?._id ?? null;
    }

    if (!therapistId) return [];

    const now = Date.now();
    const from = args.from ?? now - 24 * 60 * 60 * 1000;
    const to = args.to ?? now + 14 * 24 * 60 * 60 * 1000;
    const limit = Math.max(1, Math.min(100, args.limit ?? 50));

    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .filter((q) => q.gte(q.field("startsAt"), from))
      .filter((q) => q.lt(q.field("startsAt"), to))
      .order("asc")
      .take(limit);

    const patientIds = Array.from(new Set(appts.map((a) => a.patientId)));
    const patients = await Promise.all(
      patientIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const patientById = new Map(
      patients.filter((p) => p.row).map((p) => [p.id, p.row!]),
    );

    return appts.map((appt) => ({
      _id: appt._id,
      patientId: appt.patientId,
      patientDisplayName: patientDisplayName(patientById.get(appt.patientId)),
      startsAt: appt.startsAt,
      endsAt: appt.endsAt,
      modality: appt.modality ?? "telehealth",
      visitType: appt.visitType,
      status: appt.status,
      authorizationNumber: appt.authorizationNumber ?? null,
      runningLateAt: appt.runningLateAt ?? null,
    }));
  },
});
