import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";
import { api } from "./_generated/api";

type CancelReason =
  | "feeling_better"
  | "scheduling_conflict"
  | "too_expensive"
  | "not_a_fit"
  | "other";
type AppointmentEventType =
  | "cancelled"
  | "rescheduled"
  | "no_show_marked"
  | "kept"
  | "late_cancel"
  | "same_day_reschedule"
  | "policy_override";
type AppointmentOutcome =
  | "kept"
  | "cancelled"
  | "late_cancel"
  | "no_show"
  | "rescheduled";

async function getPolicy(ctx: QueryCtx | MutationCtx) {
  const existing = await ctx.db
    .query("practicePolicies")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();

  return (
    existing ?? {
      key: "default" as const,
      cancelNoticeHours: 24,
      sameDayThresholdHours: 24,
      lateCancelFeeCents: 0,
      noShowFeeCents: 0,
      allowTherapistOverride: true,
      updatedAt: Date.now(),
    }
  );
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveStaffTherapistId(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  actor?: Doc<"appUsers"> | null,
) {
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;

  const appUser = actor ?? (await getAppUser(ctx, clerkUserId));
  if (!appUser?.email) return null;
  const byEmail = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
    .unique();
  return byEmail?._id ?? null;
}

async function ensureStaffCanManageAppointment(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  appt: Doc<"appointments">,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const role = actor.role as string;
  if (role === "patient") throw new ConvexError("Not authorized.");
  if (role === "supervisor" || role === "admin") return { actor, role };

  const therapistId = await resolveStaffTherapistId(
    ctx,
    actorClerkUserId,
    actor,
  );
  if (!therapistId || therapistId !== appt.therapistId) {
    throw new ConvexError("Not authorized.");
  }
  return { actor, role };
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  eventType: AppointmentEventType,
  appt: {
    _id: Id<"appointments">;
    patientId: Id<"patients">;
    therapistId: Id<"therapists">;
  },
  fields: {
    reason?: CancelReason;
    note?: string;
    metadata?: Record<string, unknown>;
  },
) {
  await ctx.db.insert("appointmentEvents", {
    appointmentId: appt._id,
    patientId: appt.patientId,
    therapistId: appt.therapistId,
    actorClerkUserId: actorId,
    eventType,
    reason: fields.reason,
    note: fields.note,
    metadata: fields.metadata ? JSON.stringify(fields.metadata) : undefined,
    createdAt: Date.now(),
  });
}

async function getOrCreateStats(ctx: MutationCtx, patientId: Id<"patients">) {
  const existing = await ctx.db
    .query("patientAppointmentStats")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .unique();
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("patientAppointmentStats", {
    patientId,
    noShowCount: 0,
    lateCancelCount: 0,
    sameDayRescheduleCount: 0,
    lastFiveOutcomes: [],
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

function pushOutcome(list: AppointmentOutcome[], outcome: AppointmentOutcome) {
  const next = [...list, outcome];
  return next.slice(Math.max(0, next.length - 5));
}

export const getStatsForTherapistView = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    // Staff-only: therapist/supervisor/admin.
    const user = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!user || user.deletedAt) return null;
    if (user.role === "patient") return null;

    const stats = await ctx.db
      .query("patientAppointmentStats")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .unique();
    return stats ?? null;
  },
});

export const cancelByPatient = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    appointmentId: v.id("appointments"),
    reason: v.optional(
      v.union(
        v.literal("feeling_better"),
        v.literal("scheduling_conflict"),
        v.literal("too_expensive"),
        v.literal("not_a_fit"),
        v.literal("other"),
      ),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled") return;

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId ?? appt.patientId,
    );
    if (!resolved.patientId || resolved.patientId !== appt.patientId)
      throw new ConvexError("Not authorized.");

    const policy = await getPolicy(ctx);
    const now = Date.now();
    const hoursUntil = (appt.startsAt - now) / (60 * 60 * 1000);
    const late = hoursUntil < policy.cancelNoticeHours;
    const overridden = Boolean(appt.policyOverrideByClerkUserId);

    await ctx.db.patch(appt._id, {
      status: "cancelled",
      cancelledAt: now,
      cancelledByClerkUserId: args.actorClerkUserId,
      cancellationReason: args.reason,
      cancellationNote: args.note?.trim(),
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "cancelled", appt, {
      reason: args.reason,
      note: args.note,
    });
    if (late && !overridden) {
      await audit(ctx, args.actorClerkUserId, "late_cancel", appt, {
        reason: args.reason,
      });
      const stats = await getOrCreateStats(ctx, appt.patientId);
      await ctx.db.patch(stats._id, {
        lateCancelCount: stats.lateCancelCount + 1,
        lastFiveOutcomes: pushOutcome(stats.lastFiveOutcomes, "late_cancel"),
        updatedAt: now,
      });
    } else {
      const stats = await getOrCreateStats(ctx, appt.patientId);
      await ctx.db.patch(stats._id, {
        lastFiveOutcomes: pushOutcome(stats.lastFiveOutcomes, "cancelled"),
        updatedAt: now,
      });
    }

    // Slot opened: offer it to the waitlist (best-effort).
    await ctx.scheduler.runAfter(0, api.waitlist.offerNextForSlot, {
      therapistId: appt.therapistId,
      startsAt: appt.startsAt,
      endsAt: appt.endsAt,
      previousOfferSequence: -1,
    });

    await ctx.scheduler.runAfter(0, api.noShowPredictions.recordOutcome, {
      appointmentId: appt._id,
      outcome: "cancelled",
      occurredAt: now,
    });
  },
});

export const rescheduleByPatient = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    appointmentId: v.id("appointments"),
    newStartUtcMs: v.number(),
    durationMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.appointmentId);
    if (!existing) throw new ConvexError("Appointment not found.");
    if (existing.status !== "scheduled")
      throw new ConvexError("Only scheduled appointments can be rescheduled.");

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId ?? existing.patientId,
    );
    if (!resolved.patientId || resolved.patientId !== existing.patientId)
      throw new ConvexError("Not authorized.");

    const policy = await getPolicy(ctx);
    const now = Date.now();
    const hoursUntil = (existing.startsAt - now) / (60 * 60 * 1000);
    const sameDay = hoursUntil < policy.sameDayThresholdHours;

    // Mark old appointment cancelled (rescheduled).
    await ctx.db.patch(existing._id, {
      status: "cancelled",
      cancelledAt: now,
      cancelledByClerkUserId: args.actorClerkUserId,
      cancellationReason: "scheduling_conflict",
      cancellationNote: "Rescheduled",
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "rescheduled", existing, {
      metadata: {
        fromStartUtcMs: existing.startsAt,
        toStartUtcMs: args.newStartUtcMs,
      },
    });

    if (sameDay) {
      await audit(
        ctx,
        args.actorClerkUserId,
        "same_day_reschedule",
        existing,
        {},
      );
      const stats = await getOrCreateStats(ctx, existing.patientId);
      await ctx.db.patch(stats._id, {
        sameDayRescheduleCount: stats.sameDayRescheduleCount + 1,
        lastFiveOutcomes: pushOutcome(stats.lastFiveOutcomes, "rescheduled"),
        updatedAt: now,
      });
    }

    // Slot opened: offer it to the waitlist (best-effort).
    await ctx.scheduler.runAfter(0, api.waitlist.offerNextForSlot, {
      therapistId: existing.therapistId,
      startsAt: existing.startsAt,
      endsAt: existing.endsAt,
      previousOfferSequence: -1,
    });

    // Create new appointment (conflict check).
    const minutes = Math.max(
      15,
      Math.min(180, Math.floor(args.durationMinutes)),
    );
    const startsAt = Math.floor(args.newStartUtcMs);
    const endsAt = startsAt + minutes * 60 * 1000;

    const conflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", existing.therapistId),
      )
      .filter((q) => q.lt(q.field("startsAt"), endsAt))
      .filter((q) => q.gt(q.field("endsAt"), startsAt))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();

    if (conflicts.length > 0) {
      throw new ConvexError(
        "That time was just booked. Please pick another slot.",
      );
    }

    const newId = await ctx.db.insert("appointments", {
      patientId: existing.patientId,
      therapistId: existing.therapistId,
      startsAt,
      endsAt,
      durationMinutes: minutes,
      seriesId: existing.seriesId,
      seriesIndex: existing.seriesIndex,
      modality: existing.modality ?? "telehealth",
      status: "scheduled",
      visitType: existing.visitType,
      bookedByClerkUserId: args.actorClerkUserId,
      rescheduledFromAppointmentId: existing._id,
      rescheduledAt: now,
      createdAt: now,
      updatedAt: now,
      confirmationEmailStatus: "pending",
      confirmationSmsStatus: "pending",
    });

    // Schedule reminders for the new appointment.
    await ctx.scheduler.runAfter(0, api.reminders.scheduleForAppointment, {
      appointmentId: newId,
    });
    await ctx.scheduler.runAfter(
      0,
      api.noShowPredictions.computeForAppointment,
      { appointmentId: newId },
    );

    return { newAppointmentId: newId };
  },
});

export const overridePolicyForAppointment = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    const policy = await getPolicy(ctx);
    if (!policy.allowTherapistOverride)
      throw new ConvexError("Policy overrides are disabled.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const now = Date.now();
    await ctx.db.patch(appt._id, {
      policyOverrideByClerkUserId: args.actorClerkUserId,
      policyOverrideReason: args.reason.trim().slice(0, 500),
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "policy_override", appt, {
      note: args.reason,
    });
  },
});

export const updateByStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    startsAt: v.number(),
    durationMinutes: v.number(),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    status: v.union(
      v.literal("scheduled"),
      v.literal("completed"),
      v.literal("cancelled"),
      v.literal("no_show"),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    await ensureStaffCanManageAppointment(ctx, args.actorClerkUserId, appt);

    const durationMinutes = Math.max(
      15,
      Math.min(180, Math.floor(args.durationMinutes)),
    );
    const startsAt = Math.floor(args.startsAt);
    const endsAt = startsAt + durationMinutes * 60 * 1000;
    if (!Number.isFinite(startsAt) || startsAt <= 0) {
      throw new ConvexError("Invalid appointment start time.");
    }

    if (args.status === "scheduled") {
      const conflicts = await ctx.db
        .query("appointments")
        .withIndex("by_therapist", (q) => q.eq("therapistId", appt.therapistId))
        .filter((q) => q.lt(q.field("startsAt"), endsAt))
        .filter((q) => q.gt(q.field("endsAt"), startsAt))
        .filter((q) => q.eq(q.field("status"), "scheduled"))
        .collect();

      const hasOtherConflict = conflicts.some(
        (conflict) => conflict._id !== appt._id,
      );
      if (hasOtherConflict) {
        throw new ConvexError(
          "That time conflicts with another scheduled appointment.",
        );
      }
    }

    const now = Date.now();
    await ctx.db.patch(appt._id, {
      startsAt,
      endsAt,
      durationMinutes,
      modality: args.modality,
      visitType: args.visitType,
      status: args.status,
      updatedAt: now,
      cancelledAt:
        args.status === "cancelled" ? (appt.cancelledAt ?? now) : undefined,
      cancelledByClerkUserId:
        args.status === "cancelled"
          ? (appt.cancelledByClerkUserId ?? args.actorClerkUserId)
          : undefined,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "appointment.updated_by_staff",
      resourceType: "appointment",
      resourceId: String(appt._id),
      metadata: JSON.stringify({
        patientId: String(appt.patientId),
        therapistId: String(appt.therapistId),
        previous: {
          startsAt: appt.startsAt,
          endsAt: appt.endsAt,
          modality: appt.modality ?? "telehealth",
          visitType: appt.visitType,
          status: appt.status,
        },
        next: {
          startsAt,
          endsAt,
          modality: args.modality,
          visitType: args.visitType,
          status: args.status,
        },
        note: args.note?.trim().slice(0, 500) || undefined,
      }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const markNoShow = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled") return;

    const now = Date.now();
    await ctx.db.patch(appt._id, { status: "no_show", updatedAt: now });
    await audit(ctx, args.actorClerkUserId, "no_show_marked", appt, {
      note: args.note,
    });

    const stats = await getOrCreateStats(ctx, appt.patientId);
    await ctx.db.patch(stats._id, {
      noShowCount: stats.noShowCount + 1,
      lastFiveOutcomes: pushOutcome(stats.lastFiveOutcomes, "no_show"),
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, api.noShowPredictions.recordOutcome, {
      appointmentId: appt._id,
      outcome: "no_show",
      occurredAt: now,
    });

    // Stripe no-show fees will be triggered here once Stripe integration exists.
  },
});

export const markKept = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled") return;

    const now = Date.now();
    await ctx.db.patch(appt._id, { status: "completed", updatedAt: now });
    await audit(ctx, args.actorClerkUserId, "kept", appt, { note: args.note });

    await ctx.scheduler.runAfter(0, api.noShowPredictions.recordOutcome, {
      appointmentId: appt._id,
      outcome: "kept",
      occurredAt: now,
    });
  },
});
