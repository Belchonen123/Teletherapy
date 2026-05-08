import { ConvexError, v } from "convex/values";

import { mutation, type MutationCtx } from "./_generated/server";
import { resolvePatientIdForActor } from "./patientAccess";
import { DateTime } from "luxon";
import type { Doc, Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

type AvailabilityDoc = Doc<"therapistAvailability">;

async function getPrimaryInsurance(
  ctx: MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientInsurance")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
    .collect();

  rows.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  return rows[0] ?? null;
}

function assertZone(zone: string) {
  const check = DateTime.now().setZone(zone);
  if (!check.isValid) {
    throw new ConvexError("Invalid timezone.");
  }
}

function timeToMinutes(value: string) {
  const m = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  if (hh < 0 || hh > 24 || mm < 0 || mm > 59) return null;
  return Math.min(hh * 60 + mm, 24 * 60);
}

function isCoveredByWeeklyRule(args: {
  rule: AvailabilityDoc;
  startUtcMs: number;
  endUtcMs: number;
  visitType: "initial" | "individual" | "family" | "group";
  modality: "telehealth" | "in_person";
}) {
  if (args.rule.kind !== "weekly_rule") return false;
  if (args.rule.status !== "available" && args.rule.status !== "in_person_only")
    return false;
  if (args.rule.status === "in_person_only" && args.modality === "telehealth")
    return false;

  const zone = args.rule.timezone;
  assertZone(zone);

  const startLocal = DateTime.fromMillis(args.startUtcMs, {
    zone: "utc",
  }).setZone(zone);
  const endLocal = DateTime.fromMillis(args.endUtcMs, { zone: "utc" }).setZone(
    zone,
  );
  if (!startLocal.isValid || !endLocal.isValid) return false;

  // Weekly rules are within a single local day.
  if (startLocal.toISODate() !== endLocal.toISODate()) return false;

  const weekday0Sun = args.rule.weekday;
  if (typeof weekday0Sun !== "number") return false;
  const expectedWeekday = weekday0Sun === 0 ? 7 : weekday0Sun; // Luxon weekday: 7=Sun
  if (startLocal.weekday !== expectedWeekday) return false;

  const startMinuteLocal = startLocal.hour * 60 + startLocal.minute;
  const endMinuteLocal = endLocal.hour * 60 + endLocal.minute;

  const ruleStart = args.rule.startMinuteLocal ?? 0;
  const ruleEnd = args.rule.endMinuteLocal ?? 0;
  if (startMinuteLocal < ruleStart) return false;
  if (endMinuteLocal > ruleEnd) return false;

  const allowedVisitTypes = args.rule.visitTypes ?? [];
  if (
    allowedVisitTypes.length > 0 &&
    !allowedVisitTypes.includes(args.visitType)
  ) {
    return false;
  }

  return true;
}

function overlapsBlock(args: {
  item: AvailabilityDoc;
  startUtcMs: number;
  endUtcMs: number;
}) {
  if (args.item.status !== "blocked") return false;
  const zone = args.item.timezone;
  assertZone(zone);

  if (args.item.kind === "vacation_block") {
    const startDate = args.item.startDateLocal;
    const endDate = args.item.endDateLocal;
    if (!startDate || !endDate) return false;
    const startLocalDay = DateTime.fromMillis(args.startUtcMs, { zone: "utc" })
      .setZone(zone)
      .toISODate();
    if (!startLocalDay) return false;
    return startLocalDay >= startDate && startLocalDay <= endDate;
  }

  if (args.item.kind === "one_off_block") {
    const dateLocal = args.item.startDateLocal;
    const st = args.item.startTimeLocal;
    const et = args.item.endTimeLocal;
    if (!dateLocal || !st || !et) return false;
    const startMin = timeToMinutes(st);
    const endMin = timeToMinutes(et);
    if (startMin === null || endMin === null || endMin <= startMin)
      return false;

    const startLocal = DateTime.fromMillis(args.startUtcMs, {
      zone: "utc",
    }).setZone(zone);
    const endLocal = DateTime.fromMillis(args.endUtcMs, {
      zone: "utc",
    }).setZone(zone);
    if (!startLocal.isValid || !endLocal.isValid) return false;
    if (startLocal.toISODate() !== dateLocal) return false;

    const blockStart = startLocal.startOf("day").plus({ minutes: startMin });
    const blockEnd = startLocal.startOf("day").plus({ minutes: endMin });
    const candidateStart = startLocal;
    const candidateEnd = endLocal;

    return (
      blockStart.toMillis() < candidateEnd.toMillis() &&
      blockEnd.toMillis() > candidateStart.toMillis()
    );
  }

  return false;
}

export const book = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    therapistId: v.id("therapists"),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    startUtcMs: v.number(),
    durationMinutes: v.number(),
    eligibilityCheckId: v.optional(v.id("eligibilityChecks")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    if (!resolved.patientId) {
      throw new ConvexError("No patient context found.");
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || therapist.status !== "active") {
      throw new ConvexError("Therapist is not available.");
    }

    const minutes = Math.max(
      15,
      Math.min(180, Math.floor(args.durationMinutes)),
    );
    const startsAt = Math.floor(args.startUtcMs);
    const endsAt = startsAt + minutes * 60 * 1000;
    const now = Date.now();

    // Eligibility gate (placeholder): if the patient has a confirmed insured primary plan, booking is blocked unless eligible.
    const primaryInsurance = await getPrimaryInsurance(ctx, resolved.patientId);

    const requiresEligibility =
      primaryInsurance?.coverageStatus === "insured" &&
      Boolean(primaryInsurance.confirmedAt);

    let copayCents: number | undefined = undefined;
    let selfPayFeeCents: number | undefined = undefined;
    let selfPayMode: "self_pay" | "sliding_scale" | undefined = undefined;
    let selfPayStandardFeeCents: number | undefined = undefined;
    let slidingScaleDiscountCents: number | undefined = undefined;
    let authorizationId: Id<"authorizations"> | undefined = undefined;
    let authorizationNumber: string | undefined = undefined;
    if (requiresEligibility) {
      if (!args.eligibilityCheckId) {
        throw new ConvexError(
          "Eligibility check required. Please refresh and try again.",
        );
      }
      const check = await ctx.db.get(args.eligibilityCheckId);
      if (!check || check.patientId !== resolved.patientId) {
        throw new ConvexError(
          "Eligibility check mismatch. Please refresh and try again.",
        );
      }
      if (Date.now() > check.expiresAt) {
        throw new ConvexError(
          "Eligibility check expired. Please refresh and try again.",
        );
      }

      if (check.status === "eligible") {
        copayCents = check.copayCents ?? undefined;
      } else if (check.status === "prior_auth_required") {
        // Allow booking only if an active authorization exists with units remaining.
        const dateIso = DateTime.fromMillis(startsAt, {
          zone: "utc",
        }).toISODate();
        if (!dateIso) throw new ConvexError("Invalid appointment date.");

        const auths = await ctx.db
          .query("authorizations")
          .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
          .collect();

        const active = auths
          .filter(
            (a) => a.status === "approved" || a.status === "partial_approved",
          )
          .filter((a) => a.startDateIso <= dateIso && a.endDateIso >= dateIso)
          .filter((a) => (a.serviceTypes ?? []).includes(args.visitType));

        if (active.length === 0) {
          throw new ConvexError(
            check.reasonText ?? "Prior authorization required before booking.",
          );
        }

        // Prefer the auth with the latest end date.
        active.sort((a, b) =>
          a.endDateIso > b.endDateIso
            ? -1
            : a.endDateIso < b.endDateIso
              ? 1
              : 0,
        );
        const chosen = active[0]!;
        const cap =
          chosen.status === "partial_approved" &&
          typeof chosen.partialApprovedUnits === "number"
            ? chosen.partialApprovedUnits
            : chosen.authorizedUnits;

        const startUtc = DateTime.fromISO(chosen.startDateIso, { zone: "utc" })
          .startOf("day")
          .toMillis();
        const endUtcExclusive = DateTime.fromISO(chosen.endDateIso, {
          zone: "utc",
        })
          .plus({ days: 1 })
          .startOf("day")
          .toMillis();
        const used = await ctx.db
          .query("appointments")
          .withIndex("by_patient", (q) => q.eq("patientId", resolved.patientId))
          .filter((q) => q.gte(q.field("startsAt"), startUtc))
          .filter((q) => q.lt(q.field("startsAt"), endUtcExclusive))
          .filter((q) => q.eq(q.field("visitType"), args.visitType))
          .filter((q) => q.eq(q.field("authorizationId"), chosen._id))
          .filter((q) =>
            q.or(
              q.eq(q.field("status"), "scheduled"),
              q.eq(q.field("status"), "completed"),
            ),
          )
          .collect();

        if (used.length >= cap) {
          throw new ConvexError(
            "Prior authorization has no units remaining for this service type.",
          );
        }

        authorizationId = chosen._id;
        authorizationNumber = chosen.authorizationNumber ?? undefined;
      } else {
        const reason =
          check.reasonText ??
          (check.status === "secondary_only"
            ? "Secondary-only coverage."
            : check.status === "ineligible"
              ? "Eligibility failed."
              : "Eligibility check error.");
        throw new ConvexError(reason);
      }
    }

    // Self-pay + sliding scale: compute fee at booking time (no eligibility call).
    if (!requiresEligibility && primaryInsurance) {
      if (primaryInsurance.coverageStatus === "self_pay") {
        selfPayMode = "self_pay";
        selfPayStandardFeeCents = 12_000;
        selfPayFeeCents = 12_000;
      }
      if (primaryInsurance.coverageStatus === "sliding_scale") {
        selfPayMode = "sliding_scale";
        selfPayStandardFeeCents = 12_000;
        const profile = await ctx.db
          .query("slidingScaleProfiles")
          .withIndex("by_patient", (q) =>
            q.eq("patientId", resolved.patientId).gte("updatedAt", 0),
          )
          .order("desc")
          .take(1);
        const row = profile[0] ?? null;
        selfPayFeeCents =
          typeof row?.staffOverrideFeeCents === "number"
            ? Math.max(0, Math.floor(row.staffOverrideFeeCents))
            : 12_000;
        slidingScaleDiscountCents =
          selfPayStandardFeeCents !== undefined
            ? Math.max(0, selfPayStandardFeeCents - selfPayFeeCents)
            : undefined;
      }
    }

    const availabilityItems = await ctx.db
      .query("therapistAvailability")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .collect();

    const hasCoveringRule = availabilityItems.some((item) =>
      isCoveredByWeeklyRule({
        rule: item,
        startUtcMs: startsAt,
        endUtcMs: endsAt,
        visitType: args.visitType,
        modality: args.modality,
      }),
    );

    if (!hasCoveringRule) {
      throw new ConvexError(
        "That slot is no longer available. Please refresh and pick another time.",
      );
    }

    const isBlocked = availabilityItems.some((item) =>
      overlapsBlock({ item, startUtcMs: startsAt, endUtcMs: endsAt }),
    );
    if (isBlocked) {
      throw new ConvexError("That time is blocked. Please pick another slot.");
    }

    // Conflict check (race-safe with a second check right before insert).
    const conflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.lt(q.field("startsAt"), endsAt))
      .filter((q) => q.gt(q.field("endsAt"), startsAt))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();

    if (conflicts.length > 0) {
      throw new ConvexError(
        "That time was just booked. Please pick another slot.",
      );
    }

    const appointmentId = await ctx.db.insert("appointments", {
      patientId: resolved.patientId,
      therapistId: args.therapistId,
      startsAt,
      endsAt,
      durationMinutes: minutes,
      modality: args.modality,
      status: "scheduled",
      visitType: args.visitType,
      bookedByClerkUserId: args.actorClerkUserId,
      eligibilityCheckId: args.eligibilityCheckId,
      authorizationId,
      authorizationNumber,
      copayCents: copayCents ?? selfPayFeeCents,
      selfPayMode,
      selfPayStandardFeeCents,
      slidingScaleDiscountCents,
      confirmationEmailStatus: "pending",
      confirmationSmsStatus: "pending",
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "appointment.booked",
      "appointment",
      appointmentId,
      {
        patientId: resolved.patientId,
        therapistId: args.therapistId,
        startsAt,
        endsAt,
        visitType: args.visitType,
        modality: args.modality,
        durationMinutes: minutes,
        contextMode: resolved.mode,
      },
    );

    // Schedule appointment reminders (24h/1h/10m/start and high-risk cadence).
    await ctx.scheduler.runAfter(0, api.reminders.scheduleForAppointment, {
      appointmentId,
    });
    // Compute no-show prediction (ops-only).
    await ctx.scheduler.runAfter(
      0,
      api.noShowPredictions.computeForAppointment,
      { appointmentId },
    );

    // Recheck eligibility 24 hours before the visit so day-of issues are caught early.
    if (requiresEligibility) {
      const delayMs = Math.max(0, startsAt - now - 24 * 60 * 60 * 1000);
      await ctx.scheduler.runAfter(
        delayMs,
        api.eligibility.recheckForAppointment,
        { appointmentId },
      );
    }

    return { appointmentId };
  },
});

export const cancelAppointment = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    appointmentId: v.id("appointments"),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) {
      throw new ConvexError("Appointment not found.");
    }

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId ?? appt.patientId,
    );
    if (!resolved.patientId || resolved.patientId !== appt.patientId) {
      throw new ConvexError("Not authorized.");
    }

    if (appt.status !== "scheduled") {
      return;
    }

    const now = Date.now();
    await ctx.db.patch(appt._id, { status: "cancelled", updatedAt: now });
    await audit(
      ctx,
      args.actorClerkUserId,
      "appointment.cancelled",
      "appointment",
      appt._id,
      {
        seriesId: appt.seriesId ?? null,
      },
    );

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
