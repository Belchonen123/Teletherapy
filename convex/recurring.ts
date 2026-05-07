import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";
import Holidays from "date-holidays";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";

type VisitType = "initial" | "individual" | "family" | "group";
type Modality = "telehealth" | "in_person";
type HolidayPolicy = "skip" | "offer_alternative";

type AvailabilityDoc = Doc<"therapistAvailability">;

function assertZone(zone: string) {
  const check = DateTime.now().setZone(zone);
  if (!check.isValid) throw new ConvexError("Invalid timezone.");
}

function timeToMinutes(value: string) {
  const m = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function weekdayToLuxon(weekday0Sun: number) {
  // Luxon: 1=Mon..7=Sun
  if (weekday0Sun === 0) return 7;
  return weekday0Sun;
}

function isHolidayUs(dateIso: string) {
  const hd = new Holidays("US");
  const entries = hd.isHoliday(dateIso);
  return Boolean(entries && (Array.isArray(entries) ? entries.length : true));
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
    const day = DateTime.fromMillis(args.startUtcMs, { zone: "utc" })
      .setZone(zone)
      .toISODate();
    if (!day) return false;
    return day >= startDate && day <= endDate;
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
    return (
      blockStart.toMillis() < endLocal.toMillis() &&
      blockEnd.toMillis() > startLocal.toMillis()
    );
  }

  return false;
}

function isCoveredByWeeklyRule(args: {
  rule: AvailabilityDoc;
  startUtcMs: number;
  endUtcMs: number;
  visitType: VisitType;
  modality: Modality;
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
  if (startLocal.toISODate() !== endLocal.toISODate()) return false;

  const expectedWeekday = weekdayToLuxon(args.rule.weekday ?? -1);
  if (startLocal.weekday !== expectedWeekday) return false;

  const startMinuteLocal = startLocal.hour * 60 + startLocal.minute;
  const endMinuteLocal = endLocal.hour * 60 + endLocal.minute;
  const ruleStart = args.rule.startMinuteLocal ?? 0;
  const ruleEnd = args.rule.endMinuteLocal ?? 0;
  if (startMinuteLocal < ruleStart) return false;
  if (endMinuteLocal > ruleEnd) return false;

  const allowed = args.rule.visitTypes ?? [];
  if (allowed.length > 0 && !allowed.includes(args.visitType)) return false;
  return true;
}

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

function nextOccurrences(args: {
  startUtcMs: number;
  timezone: string;
  weekday: number; // 0..6
  timeLocal: string; // HH:mm
  weeks: number;
  intervalWeeks?: number;
}) {
  assertZone(args.timezone);
  const minutes = timeToMinutes(args.timeLocal);
  if (minutes === null) throw new ConvexError("Invalid time.");
  if (args.weekday < 0 || args.weekday > 6)
    throw new ConvexError("Invalid weekday.");
  const luxonWeekday = weekdayToLuxon(args.weekday);

  const startLocal = DateTime.fromMillis(args.startUtcMs, {
    zone: "utc",
  }).setZone(args.timezone);
  let cursor = startLocal.startOf("day");
  // Find first matching weekday (including today if matches).
  while (cursor.weekday !== luxonWeekday) {
    cursor = cursor.plus({ days: 1 });
  }

  const out: Array<{
    startUtcMs: number;
    endUtcMs: number;
    dateLocal: string;
  }> = [];
  const interval = Math.max(
    1,
    Math.min(8, Math.floor(args.intervalWeeks ?? 1)),
  );
  for (let i = 0; i < args.weeks; i += 1) {
    const day = cursor.plus({ weeks: i * interval });
    const start = day.startOf("day").plus({ minutes });
    out.push({
      startUtcMs: start.toUTC().toMillis(),
      endUtcMs: start.plus({ minutes: 60 }).toUTC().toMillis(), // duration applied later
      dateLocal: day.toISODate()!,
    });
  }
  return out;
}

async function hasConflict(
  ctx: QueryCtx | MutationCtx,
  args: { therapistId: Id<"therapists">; startUtcMs: number; endUtcMs: number },
) {
  const conflicts = await ctx.db
    .query("appointments")
    .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
    .filter((q) => q.lt(q.field("startsAt"), args.endUtcMs))
    .filter((q) => q.gt(q.field("endsAt"), args.startUtcMs))
    .filter((q) => q.eq(q.field("status"), "scheduled"))
    .collect();
  return conflicts.length > 0;
}

type PreviewArgs = {
  therapistId: Id<"therapists">;
  timezone: string;
  weekday: number;
  timeLocal: string;
  weeks: number;
  intervalWeeks?: number; // 1=weekly (default), 2=biweekly, etc.
  durationMinutes: number;
  visitType: VisitType;
  modality: Modality;
  holidayPolicy: HolidayPolicy;
  startUtcMs: number;
};

type PreviewResult = {
  weeks: number;
  durationMinutes: number;
  results: Array<{
    index: number;
    startUtcMs: number;
    endUtcMs: number;
    dateLocal: string;
    status: "ok" | "holiday" | "conflict" | "blocked" | "unavailable";
    suggestedStartUtcMs?: number;
  }>;
};

type ReadonlyCtx = QueryCtx | MutationCtx;

async function computePreview(
  ctx: ReadonlyCtx,
  args: PreviewArgs,
): Promise<PreviewResult> {
  assertZone(args.timezone);
  const weeks = Math.min(24, Math.max(1, Math.floor(args.weeks)));
  const durationMinutes = Math.max(
    15,
    Math.min(180, Math.floor(args.durationMinutes)),
  );
  const intervalWeeks = Math.max(
    1,
    Math.min(8, Math.floor(args.intervalWeeks ?? 1)),
  );

  const occurrences = nextOccurrences({
    startUtcMs: args.startUtcMs,
    timezone: args.timezone,
    weekday: args.weekday,
    timeLocal: args.timeLocal,
    weeks,
    intervalWeeks,
  });

  const availabilityItems = await ctx.db
    .query("therapistAvailability")
    .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
    .collect();

  const results: PreviewResult["results"] = [];

  for (let i = 0; i < occurrences.length; i += 1) {
    const occ = occurrences[i];
    const startUtcMs = occ.startUtcMs;
    const endUtcMs = startUtcMs + durationMinutes * 60 * 1000;

    const holiday = isHolidayUs(occ.dateLocal);
    if (holiday) {
      if (args.holidayPolicy === "offer_alternative") {
        let suggested: number | undefined;
        const baseLocal = DateTime.fromMillis(startUtcMs, {
          zone: "utc",
        }).setZone(args.timezone);
        for (let d = 1; d <= 7; d += 1) {
          const candidateLocal = baseLocal.plus({ days: d });
          const candidateStartUtcMs = candidateLocal.toUTC().toMillis();
          const candidateEndUtcMs =
            candidateStartUtcMs + durationMinutes * 60 * 1000;
          const blocked2 = availabilityItems.some((item) =>
            overlapsBlock({
              item,
              startUtcMs: candidateStartUtcMs,
              endUtcMs: candidateEndUtcMs,
            }),
          );
          const covered2 = availabilityItems.some((item) =>
            isCoveredByWeeklyRule({
              rule: item,
              startUtcMs: candidateStartUtcMs,
              endUtcMs: candidateEndUtcMs,
              visitType: args.visitType,
              modality: args.modality,
            }),
          );
          const conflict2 = await hasConflict(ctx, {
            therapistId: args.therapistId,
            startUtcMs: candidateStartUtcMs,
            endUtcMs: candidateEndUtcMs,
          });
          if (!blocked2 && covered2 && !conflict2) {
            suggested = candidateStartUtcMs;
            break;
          }
        }

        results.push({
          index: i,
          startUtcMs,
          endUtcMs,
          dateLocal: occ.dateLocal,
          status: "conflict",
          suggestedStartUtcMs: suggested,
        });
        continue;
      }

      results.push({
        index: i,
        startUtcMs,
        endUtcMs,
        dateLocal: occ.dateLocal,
        status: "holiday",
      });
      continue;
    }

    const blocked = availabilityItems.some((item) =>
      overlapsBlock({ item, startUtcMs, endUtcMs }),
    );
    if (blocked) {
      results.push({
        index: i,
        startUtcMs,
        endUtcMs,
        dateLocal: occ.dateLocal,
        status: "blocked",
      });
      continue;
    }

    const covered = availabilityItems.some((item) =>
      isCoveredByWeeklyRule({
        rule: item,
        startUtcMs,
        endUtcMs,
        visitType: args.visitType,
        modality: args.modality,
      }),
    );
    if (!covered) {
      results.push({
        index: i,
        startUtcMs,
        endUtcMs,
        dateLocal: occ.dateLocal,
        status: "unavailable",
      });
      continue;
    }

    const conflict = await hasConflict(ctx, {
      therapistId: args.therapistId,
      startUtcMs,
      endUtcMs,
    });
    if (!conflict) {
      results.push({
        index: i,
        startUtcMs,
        endUtcMs,
        dateLocal: occ.dateLocal,
        status: "ok",
      });
      continue;
    }

    let suggested: number | undefined;
    const baseLocal = DateTime.fromMillis(startUtcMs, { zone: "utc" }).setZone(
      args.timezone,
    );
    for (let d = 1; d <= 7; d += 1) {
      const candidateLocal = baseLocal.plus({ days: d });
      const candidateStartUtcMs = candidateLocal.toUTC().toMillis();
      const candidateEndUtcMs =
        candidateStartUtcMs + durationMinutes * 60 * 1000;
      const blocked2 = availabilityItems.some((item) =>
        overlapsBlock({
          item,
          startUtcMs: candidateStartUtcMs,
          endUtcMs: candidateEndUtcMs,
        }),
      );
      const covered2 = availabilityItems.some((item) =>
        isCoveredByWeeklyRule({
          rule: item,
          startUtcMs: candidateStartUtcMs,
          endUtcMs: candidateEndUtcMs,
          visitType: args.visitType,
          modality: args.modality,
        }),
      );
      const conflict2 = await hasConflict(ctx, {
        therapistId: args.therapistId,
        startUtcMs: candidateStartUtcMs,
        endUtcMs: candidateEndUtcMs,
      });
      if (!blocked2 && covered2 && !conflict2) {
        suggested = candidateStartUtcMs;
        break;
      }
    }

    results.push({
      index: i,
      startUtcMs,
      endUtcMs,
      dateLocal: occ.dateLocal,
      status: "conflict",
      suggestedStartUtcMs: suggested,
    });
  }

  return { weeks, durationMinutes, results };
}

export const previewSeries = query({
  args: {
    therapistId: v.id("therapists"),
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    timezone: v.string(),
    weekday: v.number(),
    timeLocal: v.string(),
    weeks: v.number(),
    intervalWeeks: v.optional(v.number()),
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    holidayPolicy: v.union(v.literal("skip"), v.literal("offer_alternative")),
    startUtcMs: v.number(),
  },
  handler: async (ctx, args) => {
    void args.actorClerkUserId;
    void args.targetPatientId;
    return await computePreview(ctx, {
      therapistId: args.therapistId,
      timezone: args.timezone,
      weekday: args.weekday,
      timeLocal: args.timeLocal,
      weeks: args.weeks,
      intervalWeeks: args.intervalWeeks ?? 1,
      durationMinutes: args.durationMinutes,
      visitType: args.visitType as VisitType,
      modality: args.modality as Modality,
      holidayPolicy: args.holidayPolicy as HolidayPolicy,
      startUtcMs: args.startUtcMs,
    });
  },
});

export const createSeries = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    therapistId: v.id("therapists"),
    timezone: v.string(),
    weekday: v.number(),
    timeLocal: v.string(),
    weeks: v.number(),
    intervalWeeks: v.optional(v.number()),
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    holidayPolicy: v.union(v.literal("skip"), v.literal("offer_alternative")),
    startUtcMs: v.number(),
    overrideSuggested: v.optional(
      v.array(v.object({ index: v.number(), startUtcMs: v.number() })),
    ),
    proposedByTherapist: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );
    if (!resolved.patientId) throw new ConvexError("No patient context found.");

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || therapist.status !== "active")
      throw new ConvexError("Therapist is not available.");

    const weeks = Math.min(24, Math.max(1, Math.floor(args.weeks)));
    const durationMinutes = Math.max(
      15,
      Math.min(180, Math.floor(args.durationMinutes)),
    );

    const preview = await computePreview(ctx, {
      therapistId: args.therapistId,
      timezone: args.timezone,
      weekday: args.weekday,
      timeLocal: args.timeLocal,
      weeks,
      intervalWeeks: args.intervalWeeks ?? 1,
      durationMinutes,
      visitType: args.visitType as VisitType,
      modality: args.modality as Modality,
      holidayPolicy: args.holidayPolicy as HolidayPolicy,
      startUtcMs: args.startUtcMs,
    });

    const overrides = new Map<number, number>();
    for (const row of args.overrideSuggested ?? []) {
      overrides.set(row.index, row.startUtcMs);
    }

    return await createSeriesInternal(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      patientId: resolved.patientId,
      therapistId: args.therapistId,
      timezone: args.timezone,
      weekday: args.weekday,
      timeLocal: args.timeLocal,
      weeks,
      intervalWeeks: args.intervalWeeks ?? 1,
      durationMinutes,
      visitType: args.visitType as VisitType,
      modality: args.modality as Modality,
      holidayPolicy: args.holidayPolicy as HolidayPolicy,
      startUtcMs: args.startUtcMs,
      proposedByTherapist: Boolean(args.proposedByTherapist),
      overrides,
      preview,
    });
  },
});

async function createSeriesInternal(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    patientId: Id<"patients">;
    therapistId: Id<"therapists">;
    timezone: string;
    weekday: number;
    timeLocal: string;
    weeks: number;
    intervalWeeks?: number;
    durationMinutes: number;
    visitType: VisitType;
    modality: Modality;
    holidayPolicy: HolidayPolicy;
    startUtcMs: number;
    proposedByTherapist: boolean;
    overrides: Map<number, number>;
    preview: PreviewResult;
  },
) {
  const seriesId = `series_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const now = Date.now();

  await ctx.db.insert("appointmentSeries", {
    seriesId,
    patientId: args.patientId,
    therapistId: args.therapistId,
    timezone: args.timezone,
    weekday: args.weekday,
    timeLocal: args.timeLocal,
    weeks: args.weeks,
    intervalWeeks: Math.max(
      1,
      Math.min(8, Math.floor(args.intervalWeeks ?? 1)),
    ),
    durationMinutes: args.durationMinutes,
    visitType: args.visitType,
    modality: args.modality,
    holidayPolicy: args.holidayPolicy,
    status: "active",
    proposedByTherapist: args.proposedByTherapist,
    createdAt: now,
    updatedAt: now,
  });

  let created = 0;
  let skipped = 0;

  for (const item of args.preview.results) {
    if (item.status === "holiday" && args.holidayPolicy === "skip") {
      skipped += 1;
      continue;
    }

    const startUtcMs = args.overrides.get(item.index) ?? item.startUtcMs;
    const endUtcMs = startUtcMs + args.durationMinutes * 60 * 1000;

    if (item.status === "conflict" && !args.overrides.has(item.index)) {
      throw new ConvexError(
        "Series has conflicts. Resolve conflicts before creating.",
      );
    }

    if (item.status === "blocked" || item.status === "unavailable") {
      throw new ConvexError(
        "Series includes unavailable times. Adjust the pattern.",
      );
    }

    const conflict = await hasConflict(ctx, {
      therapistId: args.therapistId,
      startUtcMs,
      endUtcMs,
    });
    if (conflict) {
      throw new ConvexError(
        "One of the series slots was just booked. Please refresh and try again.",
      );
    }

    await ctx.db.insert("appointments", {
      patientId: args.patientId,
      therapistId: args.therapistId,
      startsAt: startUtcMs,
      endsAt: endUtcMs,
      durationMinutes: args.durationMinutes,
      seriesId,
      seriesIndex: item.index,
      modality: args.modality,
      status: "scheduled",
      visitType: args.visitType,
      bookedByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    created += 1;
  }

  await audit(
    ctx,
    args.actorClerkUserId,
    "series.created",
    "appointmentSeries",
    seriesId,
    {
      patientId: args.patientId,
      therapistId: args.therapistId,
      weeks: args.weeks,
      created,
      skipped,
      holidayPolicy: args.holidayPolicy,
    },
  );

  return { seriesId, created, skipped };
}

export const cancelSeries = mutation({
  args: {
    actorClerkUserId: v.string(),
    seriesId: v.string(),
    scope: v.union(v.literal("one"), v.literal("all")),
    appointmentId: v.optional(v.id("appointments")),
  },
  handler: async (ctx, args) => {
    const series = await ctx.db
      .query("appointmentSeries")
      .withIndex("by_series_id", (q) => q.eq("seriesId", args.seriesId))
      .unique();
    if (!series) throw new ConvexError("Series not found.");

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      series.patientId,
    );
    if (!resolved.patientId) throw new ConvexError("Not authorized.");

    const now = Date.now();

    if (args.scope === "all") {
      await ctx.db.patch(series._id, {
        status: "cancelled",
        cancelledAt: now,
        updatedAt: now,
      });
      const appts = await ctx.db
        .query("appointments")
        .withIndex("by_series", (q) => q.eq("seriesId", args.seriesId))
        .collect();
      for (const appt of appts) {
        if (appt.status === "scheduled") {
          await ctx.db.patch(appt._id, { status: "cancelled", updatedAt: now });
        }
      }
      await audit(
        ctx,
        args.actorClerkUserId,
        "series.cancelled_all",
        "appointmentSeries",
        args.seriesId,
        { count: appts.length },
      );
      return;
    }

    if (!args.appointmentId) throw new ConvexError("Appointment is required.");
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt || appt.seriesId !== args.seriesId)
      throw new ConvexError("Appointment not found in series.");
    await ctx.db.patch(appt._id, { status: "cancelled", updatedAt: now });
    await audit(
      ctx,
      args.actorClerkUserId,
      "series.cancelled_one",
      "appointment",
      appt._id,
      { seriesId: args.seriesId },
    );
  },
});

export const createProposalByTherapist = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    timezone: v.string(),
    weekday: v.number(),
    timeLocal: v.string(),
    weeks: v.number(),
    intervalWeeks: v.optional(v.number()),
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    holidayPolicy: v.union(v.literal("skip"), v.literal("offer_alternative")),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Therapist proposal is staff-only; we rely on therapistId being validated elsewhere for now.
    assertZone(args.timezone);
    const now = Date.now();
    const proposalId = `proposal_${now}_${Math.random().toString(16).slice(2)}`;
    await ctx.db.insert("recurringSeriesProposals", {
      proposalId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      createdByClerkUserId: args.actorClerkUserId,
      timezone: args.timezone,
      weekday: args.weekday,
      timeLocal: args.timeLocal,
      weeks: Math.min(24, Math.max(1, Math.floor(args.weeks))),
      intervalWeeks: Math.max(
        1,
        Math.min(8, Math.floor(args.intervalWeeks ?? 1)),
      ),
      durationMinutes: Math.max(
        15,
        Math.min(180, Math.floor(args.durationMinutes)),
      ),
      visitType: args.visitType,
      modality: args.modality,
      holidayPolicy: args.holidayPolicy,
      status: "pending",
      message: args.message?.trim(),
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "series.proposed",
      "recurringSeriesProposal",
      proposalId,
      {
        patientId: args.patientId,
        therapistId: args.therapistId,
        weeks: args.weeks,
      },
    );

    return { proposalId };
  },
});

export const listProposalsForPatient = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );
    if (!resolved.patientId) return [];

    return await ctx.db
      .query("recurringSeriesProposals")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", resolved.patientId).eq("status", "pending"),
      )
      .collect();
  },
});

export const respondToProposal = mutation({
  args: {
    actorClerkUserId: v.string(),
    proposalId: v.string(),
    action: v.union(v.literal("accept"), v.literal("decline")),
  },
  handler: async (ctx, args) => {
    const proposal = await ctx.db
      .query("recurringSeriesProposals")
      .withIndex("by_proposal_id", (q) => q.eq("proposalId", args.proposalId))
      .unique();
    if (!proposal) throw new ConvexError("Proposal not found.");

    const resolved = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      proposal.patientId,
    );
    if (!resolved.patientId) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.patch(proposal._id, {
      status: args.action === "accept" ? "accepted" : "declined",
      respondedAt: now,
      updatedAt: now,
    });

    if (args.action === "accept") {
      const preview = await computePreview(ctx, {
        therapistId: proposal.therapistId,
        timezone: proposal.timezone,
        weekday: proposal.weekday,
        timeLocal: proposal.timeLocal,
        weeks: proposal.weeks,
        intervalWeeks: proposal.intervalWeeks ?? 1,
        durationMinutes: proposal.durationMinutes,
        visitType: proposal.visitType as VisitType,
        modality: proposal.modality as Modality,
        holidayPolicy: proposal.holidayPolicy as HolidayPolicy,
        startUtcMs: Date.now(),
      });

      const overrides = new Map<number, number>();
      for (const item of preview.results) {
        if (item.status === "conflict" && item.suggestedStartUtcMs) {
          overrides.set(item.index, item.suggestedStartUtcMs);
        }
      }

      await createSeriesInternal(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        patientId: proposal.patientId,
        therapistId: proposal.therapistId,
        timezone: proposal.timezone,
        weekday: proposal.weekday,
        timeLocal: proposal.timeLocal,
        weeks: proposal.weeks,
        intervalWeeks: proposal.intervalWeeks ?? 1,
        durationMinutes: proposal.durationMinutes,
        visitType: proposal.visitType as VisitType,
        modality: proposal.modality as Modality,
        holidayPolicy: proposal.holidayPolicy as HolidayPolicy,
        startUtcMs: Date.now(),
        proposedByTherapist: true,
        overrides,
        preview,
      });
    }

    await audit(
      ctx,
      args.actorClerkUserId,
      "series.proposal.responded",
      "recurringSeriesProposal",
      proposal.proposalId,
      {
        action: args.action,
      },
    );
  },
});
