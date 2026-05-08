import { DateTime } from "luxon";
import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { type Doc, type Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function isStaffRole(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getTherapistByActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  devRole?: AppRole,
) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  const role = devRole ?? (user.role as AppRole);
  if (!isStaffRole(role)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  if (byClerk) {
    return { role, therapistId: byClerk._id };
  }

  // Fallback by email if needed.
  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail) {
      return { role, therapistId: byEmail._id };
    }
  }

  if (devRole && isStaffRole(devRole)) {
    const fallback = await ctx.db
      .query("therapists")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .first();

    return { role, therapistId: fallback?._id ?? null };
  }

  return { role, therapistId: null };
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

function assertZone(zone: string) {
  const check = DateTime.now().setZone(zone);
  if (!check.isValid) {
    throw new ConvexError("Invalid timezone.");
  }
}

function toIsoDate(value: string, zone: string) {
  const dt = DateTime.fromISO(value, { zone });
  if (!dt.isValid) {
    throw new ConvexError("Invalid local date.");
  }
  return dt.toISODate();
}

function weekdayToLuxon(weekday0Sun: number) {
  // Luxon: 1=Monday..7=Sunday. Our UI: 0=Sunday..6=Saturday.
  if (weekday0Sun === 0) return 7;
  return weekday0Sun;
}

function minutesToTime(minuteOfDay: number) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.floor(minuteOfDay)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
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

function buildUtcIntervalFromLocalDateTime(args: {
  zone: string;
  dateIso: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}) {
  const start = DateTime.fromISO(`${args.dateIso}T${args.startTime}`, {
    zone: args.zone,
  });
  const end = DateTime.fromISO(`${args.dateIso}T${args.endTime}`, {
    zone: args.zone,
  });
  if (!start.isValid || !end.isValid) return null;
  if (end <= start) return null;
  return {
    startUtcMs: start.toUTC().toMillis(),
    endUtcMs: end.toUTC().toMillis(),
  };
}

export const upsertWeeklyRule = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    therapistId: v.optional(v.id("therapists")),
    timezone: v.string(),
    weekday: v.number(), // 0..6
    startMinuteLocal: v.number(),
    endMinuteLocal: v.number(),
    status: v.union(
      v.literal("available"),
      v.literal("blocked"),
      v.literal("in_person_only"),
    ),
    visitTypes: v.optional(
      v.array(
        v.union(
          v.literal("initial"),
          v.literal("individual"),
          v.literal("family"),
          v.literal("group"),
        ),
      ),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertZone(args.timezone);
    if (args.weekday < 0 || args.weekday > 6)
      throw new ConvexError("Invalid weekday.");
    if (args.startMinuteLocal < 0 || args.startMinuteLocal >= 24 * 60)
      throw new ConvexError("Invalid start minute.");
    if (args.endMinuteLocal <= 0 || args.endMinuteLocal > 24 * 60)
      throw new ConvexError("Invalid end minute.");
    if (args.endMinuteLocal <= args.startMinuteLocal)
      throw new ConvexError("End must be after start.");

    const actor = await getTherapistByActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!actor?.role) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin") {
      if (!actor.therapistId)
        throw new ConvexError("No therapist profile linked.");
      if (args.therapistId && args.therapistId !== actor.therapistId) {
        throw new ConvexError("You can only edit your own availability.");
      }
    }

    const therapistId = (args.therapistId ??
      actor.therapistId) as Id<"therapists"> | null;
    if (!therapistId) throw new ConvexError("Therapist not found.");

    const now = Date.now();
    const existing = await ctx.db
      .query("therapistAvailability")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .filter((q) => q.eq(q.field("kind"), "weekly_rule"))
      .filter((q) => q.eq(q.field("weekday"), args.weekday))
      .filter((q) => q.eq(q.field("startMinuteLocal"), args.startMinuteLocal))
      .filter((q) => q.eq(q.field("endMinuteLocal"), args.endMinuteLocal))
      .unique();

    const patch = {
      therapistId,
      timezone: args.timezone,
      kind: "weekly_rule" as const,
      status: args.status,
      visitTypes: args.visitTypes,
      weekday: args.weekday,
      startMinuteLocal: Math.floor(args.startMinuteLocal),
      endMinuteLocal: Math.floor(args.endMinuteLocal),
      note: args.note?.trim(),
      updatedAt: now,
    };

    const id = existing
      ? await (async () => {
          await ctx.db.patch(existing._id, patch);
          return existing._id;
        })()
      : await ctx.db.insert("therapistAvailability", {
          ...patch,
          createdAt: now,
        });

    await audit(
      ctx,
      args.actorClerkUserId,
      "availability.weekly_rule.upserted",
      "therapistAvailability",
      id,
      {
        therapistId,
        weekday: args.weekday,
        status: args.status,
        visitTypes: args.visitTypes ?? null,
      },
    );

    return id;
  },
});

export const createOneOffBlock = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    therapistId: v.optional(v.id("therapists")),
    timezone: v.string(),
    dateLocal: v.string(), // YYYY-MM-DD
    startTimeLocal: v.string(), // HH:mm
    endTimeLocal: v.string(), // HH:mm
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertZone(args.timezone);
    const startMin = timeToMinutes(args.startTimeLocal);
    const endMin = timeToMinutes(args.endTimeLocal);
    if (startMin === null || endMin === null || endMin <= startMin) {
      throw new ConvexError("Invalid time range.");
    }

    const actor = await getTherapistByActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!actor?.role) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin") {
      if (!actor.therapistId)
        throw new ConvexError("No therapist profile linked.");
      if (args.therapistId && args.therapistId !== actor.therapistId) {
        throw new ConvexError("You can only edit your own availability.");
      }
    }
    const therapistId = (args.therapistId ??
      actor.therapistId) as Id<"therapists"> | null;
    if (!therapistId) throw new ConvexError("Therapist not found.");

    const dateIso = toIsoDate(args.dateLocal, args.timezone) ?? args.dateLocal;
    const now = Date.now();
    const id = await ctx.db.insert("therapistAvailability", {
      therapistId,
      timezone: args.timezone,
      kind: "one_off_block",
      status: "blocked",
      startDateLocal: dateIso,
      endDateLocal: dateIso,
      startTimeLocal: args.startTimeLocal,
      endTimeLocal: args.endTimeLocal,
      note: args.note?.trim(),
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "availability.one_off_block.created",
      "therapistAvailability",
      id,
      {
        therapistId,
        dateLocal: dateIso,
        startTimeLocal: args.startTimeLocal,
        endTimeLocal: args.endTimeLocal,
      },
    );

    return id;
  },
});

export const createVacationBlock = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    therapistId: v.optional(v.id("therapists")),
    timezone: v.string(),
    startDateLocal: v.string(),
    endDateLocal: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertZone(args.timezone);
    const startIso = toIsoDate(args.startDateLocal, args.timezone);
    const endIso = toIsoDate(args.endDateLocal, args.timezone);
    if (!startIso || !endIso) throw new ConvexError("Invalid dates.");
    if (
      DateTime.fromISO(endIso, { zone: args.timezone }) <
      DateTime.fromISO(startIso, { zone: args.timezone })
    ) {
      throw new ConvexError("End date must be after start date.");
    }

    const actor = await getTherapistByActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!actor?.role) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin") {
      if (!actor.therapistId)
        throw new ConvexError("No therapist profile linked.");
      if (args.therapistId && args.therapistId !== actor.therapistId) {
        throw new ConvexError("You can only edit your own availability.");
      }
    }
    const therapistId = (args.therapistId ??
      actor.therapistId) as Id<"therapists"> | null;
    if (!therapistId) throw new ConvexError("Therapist not found.");

    const now = Date.now();
    const id = await ctx.db.insert("therapistAvailability", {
      therapistId,
      timezone: args.timezone,
      kind: "vacation_block",
      status: "blocked",
      startDateLocal: startIso,
      endDateLocal: endIso,
      note: args.note?.trim() || "Vacation",
      createdAt: now,
      updatedAt: now,
    });

    // Placeholder notice behavior: we’ll compute impacted appointments later when scheduling is live.
    await audit(
      ctx,
      args.actorClerkUserId,
      "availability.vacation_block.created",
      "therapistAvailability",
      id,
      {
        therapistId,
        startDateLocal: startIso,
        endDateLocal: endIso,
        notice:
          "Patients impacted will be notified when appointment messaging is enabled.",
      },
    );

    return id;
  },
});

export const setTherapistPreferences = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    therapistId: v.optional(v.id("therapists")),
    timezone: v.optional(v.string()),
    bufferMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistByActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!actor?.role) throw new ConvexError("Not authorized.");

    const therapistId =
      actor.role === "admin"
        ? ((args.therapistId ?? null) as Id<"therapists"> | null)
        : (actor.therapistId as Id<"therapists"> | null);

    if (!therapistId) throw new ConvexError("Therapist not found.");

    if (args.timezone) assertZone(args.timezone);
    const buffer = args.bufferMinutes;
    if (buffer !== undefined && (buffer < 0 || buffer > 60)) {
      throw new ConvexError("Buffer minutes must be between 0 and 60.");
    }

    const now = Date.now();
    await ctx.db.patch(therapistId, {
      timezone: args.timezone ?? undefined,
      bufferMinutes: buffer ?? undefined,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "availability.preferences.updated",
      "therapists",
      therapistId,
      {
        timezone: args.timezone ?? null,
        bufferMinutes: buffer ?? null,
      },
    );
  },
});

export const listForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    therapistId: v.optional(v.id("therapists")),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistByActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!actor?.role) return null;

    const targetTherapistId =
      actor.role === "admin" || actor.role === "supervisor"
        ? (args.therapistId ?? actor.therapistId ?? null)
        : (actor.therapistId ?? null);

    if (!targetTherapistId) return null;

    const therapist = await ctx.db.get(targetTherapistId);
    if (!therapist) return null;

    const items = await ctx.db
      .query("therapistAvailability")
      .withIndex("by_therapist", (q) => q.eq("therapistId", targetTherapistId))
      .collect();

    return {
      therapistId: targetTherapistId,
      therapistName: therapist.displayName,
      timezone: therapist.timezone ?? "America/New_York",
      bufferMinutes: therapist.bufferMinutes ?? 15,
      items,
    };
  },
});

type AvailabilityDoc = Doc<"therapistAvailability">;

type WeeklyRuleDoc = AvailabilityDoc & {
  kind: "weekly_rule";
  weekday: number;
  startMinuteLocal: number;
  endMinuteLocal: number;
  status: "available" | "blocked" | "in_person_only";
  timezone: string;
};

type OneOffBlockDoc = AvailabilityDoc & {
  kind: "one_off_block";
  status: "blocked";
  timezone: string;
  startDateLocal: string;
  endDateLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
};

type VacationBlockDoc = AvailabilityDoc & {
  kind: "vacation_block";
  status: "blocked";
  timezone: string;
  startDateLocal: string;
  endDateLocal: string;
};

function expandWeeklyRule(args: {
  rule: WeeklyRuleDoc;
  rangeStartUtcMs: number;
  rangeEndUtcMs: number;
}) {
  const zone = args.rule.timezone as string;
  const weekday0 = args.rule.weekday as number;
  const startMinute = args.rule.startMinuteLocal as number;
  const endMinute = args.rule.endMinuteLocal as number;
  const status = args.rule.status as string;
  const visitTypes = (args.rule.visitTypes ?? []) as string[];

  if (
    weekday0 === undefined ||
    startMinute === undefined ||
    endMinute === undefined
  )
    return [];

  const startUtc = DateTime.fromMillis(args.rangeStartUtcMs, { zone: "utc" });
  const endUtc = DateTime.fromMillis(args.rangeEndUtcMs, { zone: "utc" });
  const startLocal = startUtc.setZone(zone);
  const endLocal = endUtc.setZone(zone);

  const luxonWeekday = weekdayToLuxon(weekday0);

  let cursor = startLocal.startOf("day");
  const out: Array<{
    startUtcMs: number;
    endUtcMs: number;
    status: string;
    visitTypes: string[];
    sourceId: string;
  }> = [];

  while (cursor <= endLocal) {
    if (cursor.weekday === luxonWeekday) {
      const dateIso = cursor.toISODate();
      const startTime = minutesToTime(startMinute);
      const endTime = minutesToTime(endMinute);
      const interval = buildUtcIntervalFromLocalDateTime({
        zone,
        dateIso: dateIso!,
        startTime,
        endTime,
      });
      if (
        interval &&
        interval.endUtcMs > args.rangeStartUtcMs &&
        interval.startUtcMs < args.rangeEndUtcMs
      ) {
        out.push({
          startUtcMs: interval.startUtcMs,
          endUtcMs: interval.endUtcMs,
          status,
          visitTypes,
          sourceId: String(args.rule._id),
        });
      }
    }
    cursor = cursor.plus({ days: 1 });
  }

  return out;
}

function expandOneOffOrVacation(args: {
  item: OneOffBlockDoc | VacationBlockDoc;
  rangeStartUtcMs: number;
  rangeEndUtcMs: number;
}) {
  const zone = args.item.timezone;
  const status = args.item.status;
  const visitTypes = (args.item.visitTypes ?? []) as string[];

  const startDate = args.item.startDateLocal;
  const endDate = args.item.endDateLocal;

  const start = DateTime.fromISO(startDate, { zone }).startOf("day");
  const end = DateTime.fromISO(endDate, { zone }).endOf("day");
  if (!start.isValid || !end.isValid) return [];

  if (args.item.kind === "one_off_block") {
    const st = args.item.startTimeLocal;
    const et = args.item.endTimeLocal;
    const interval = buildUtcIntervalFromLocalDateTime({
      zone,
      dateIso: startDate,
      startTime: st,
      endTime: et,
    });
    if (!interval) return [];
    return interval.endUtcMs > args.rangeStartUtcMs &&
      interval.startUtcMs < args.rangeEndUtcMs
      ? [
          {
            startUtcMs: interval.startUtcMs,
            endUtcMs: interval.endUtcMs,
            status,
            visitTypes,
            sourceId: String(args.item._id),
          },
        ]
      : [];
  }

  // Vacation blocks the whole days.
  const startUtcMs = start.toUTC().toMillis();
  const endUtcMs = end.toUTC().toMillis();
  if (endUtcMs <= args.rangeStartUtcMs || startUtcMs >= args.rangeEndUtcMs)
    return [];
  return [
    {
      startUtcMs,
      endUtcMs,
      status,
      visitTypes,
      sourceId: String(args.item._id),
    },
  ];
}

export const getSlotsForBooking = query({
  args: {
    therapistId: v.id("therapists"),
    rangeStartUtcMs: v.number(),
    rangeEndUtcMs: v.number(),
    // For UI-only rendering of labels; data remains UTC.
    patientTimezone: v.string(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    durationMinutes: v.number(),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
  },
  handler: async (ctx, args) => {
    assertZone(args.patientTimezone);

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || therapist.status !== "active")
      return { slots: [], bufferMinutes: 15 };

    const items = await ctx.db
      .query("therapistAvailability")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .collect();

    const expanded: Array<{
      startUtcMs: number;
      endUtcMs: number;
      status: string;
      visitTypes: string[];
      sourceId: string;
    }> = [];

    for (const item of items) {
      if (item.kind === "weekly_rule") {
        expanded.push(
          ...expandWeeklyRule({
            rule: item as WeeklyRuleDoc,
            rangeStartUtcMs: args.rangeStartUtcMs,
            rangeEndUtcMs: args.rangeEndUtcMs,
          }),
        );
      } else {
        expanded.push(
          ...expandOneOffOrVacation({
            item: item as OneOffBlockDoc | VacationBlockDoc,
            rangeStartUtcMs: args.rangeStartUtcMs,
            rangeEndUtcMs: args.rangeEndUtcMs,
          }),
        );
      }
    }

    // Apply blocks over availability (simple subtraction by filtering overlapping availability).
    const blocks = expanded.filter((s) => s.status === "blocked");
    const avail = expanded.filter(
      (s) => s.status === "available" || s.status === "in_person_only",
    );

    const filteredAvail = avail.filter((slot) => {
      return !blocks.some(
        (b) => b.startUtcMs < slot.endUtcMs && b.endUtcMs > slot.startUtcMs,
      );
    });

    const existingAppointments = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.gte(q.field("startsAt"), args.rangeStartUtcMs))
      .filter((q) => q.lt(q.field("startsAt"), args.rangeEndUtcMs))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();

    // Split into 30-minute bookable windows, respecting buffer (best-effort).
    const bufferMinutes = therapist.bufferMinutes ?? 15;
    const slotMs =
      Math.max(15, Math.min(180, Math.floor(args.durationMinutes))) * 60 * 1000;
    const bufferMs = bufferMinutes * 60 * 1000;
    const windows: Array<{
      startUtcMs: number;
      endUtcMs: number;
      status: "available" | "in_person_only";
      visitTypes: string[];
    }> = [];

    for (const slot of filteredAvail) {
      if (
        slot.visitTypes?.length &&
        !slot.visitTypes.includes(args.visitType)
      ) {
        continue;
      }

      if (slot.status === "in_person_only" && args.modality === "telehealth") {
        continue;
      }

      let cursor = slot.startUtcMs;
      while (cursor + slotMs <= slot.endUtcMs) {
        const candidateStart = cursor;
        const candidateEnd = cursor + slotMs;
        const overlapsBooked = existingAppointments.some(
          (appt) =>
            appt.startsAt < candidateEnd && appt.endsAt > candidateStart,
        );
        if (!overlapsBooked) {
          windows.push({
            startUtcMs: candidateStart,
            endUtcMs: candidateEnd,
            status:
              slot.status === "in_person_only" ? "in_person_only" : "available",
            visitTypes: slot.visitTypes ?? [],
          });
        }
        cursor = cursor + slotMs + bufferMs;
      }
    }

    // Sort and cap.
    windows.sort((a, b) => a.startUtcMs - b.startUtcMs);

    return { slots: windows.slice(0, 240), bufferMinutes };
  },
});

export const getPracticeCapacity = query({
  args: {
    actorClerkUserId: v.string(),
    rangeStartUtcMs: v.number(),
    rangeEndUtcMs: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistByActor(ctx, args.actorClerkUserId);
    if (!actor?.role) return [];
    if (!isStaffRole(actor.role)) return [];

    const therapists =
      actor.role === "therapist"
        ? actor.therapistId
          ? [await ctx.db.get(actor.therapistId)].filter(
              (therapist): therapist is Doc<"therapists"> => Boolean(therapist),
            )
          : []
        : await ctx.db
            .query("therapists")
            .withIndex("by_status", (q) => q.eq("status", "active"))
            .collect();

    const results: Array<{
      therapistId: Id<"therapists">;
      displayName: string;
      availableSlots: number;
    }> = [];

    for (const t of therapists) {
      const items = await ctx.db
        .query("therapistAvailability")
        .withIndex("by_therapist", (q) => q.eq("therapistId", t._id))
        .collect();

      const expanded: Array<{
        startUtcMs: number;
        endUtcMs: number;
        status: string;
        visitTypes: string[];
        sourceId: string;
      }> = [];
      for (const item of items) {
        if (item.kind === "weekly_rule") {
          expanded.push(
            ...expandWeeklyRule({
              rule: item as WeeklyRuleDoc,
              rangeStartUtcMs: args.rangeStartUtcMs,
              rangeEndUtcMs: args.rangeEndUtcMs,
            }),
          );
        } else {
          expanded.push(
            ...expandOneOffOrVacation({
              item: item as OneOffBlockDoc | VacationBlockDoc,
              rangeStartUtcMs: args.rangeStartUtcMs,
              rangeEndUtcMs: args.rangeEndUtcMs,
            }),
          );
        }
      }

      const blocks = expanded.filter((s) => s.status === "blocked");
      const avail = expanded.filter(
        (s) => s.status === "available" || s.status === "in_person_only",
      );
      const filtered = avail.filter(
        (slot) =>
          !blocks.some(
            (b) => b.startUtcMs < slot.endUtcMs && b.endUtcMs > slot.startUtcMs,
          ),
      );

      let count = 0;
      for (const slot of filtered) {
        count += Math.max(
          0,
          Math.floor((slot.endUtcMs - slot.startUtcMs) / (30 * 60 * 1000)),
        );
      }

      results.push({
        therapistId: t._id,
        displayName: t.displayName,
        availableSlots: count,
      });
    }

    results.sort((a, b) => b.availableSlots - a.availableSlots);
    return results;
  },
});
