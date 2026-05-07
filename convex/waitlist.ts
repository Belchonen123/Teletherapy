import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";

import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolvePatientIdForActor } from "./patientAccess";

type VisitType = "initial" | "individual" | "family" | "group";
type Modality = "telehealth" | "in_person";

function normalizeList(values: string[] | undefined) {
  return Array.from(
    new Set(
      (values ?? [])
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  );
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function toBasicAuth(user: string, pass: string) {
  const raw = `${user}:${pass}`;
  // Convex actions run on Node; Buffer should exist, but keep a browser fallback for safety.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const maybeBuffer = (globalThis as any).Buffer as
    | undefined
    | { from: (s: string) => { toString: (e: string) => string } };
  if (maybeBuffer?.from) {
    return maybeBuffer.from(raw).toString("base64");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const btoaFn = (globalThis as any).btoa as
    | undefined
    | ((s: string) => string);
  if (btoaFn) return btoaFn(raw);
  throw new Error("Base64 encoding not available.");
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  actionName: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action: actionName,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

function matchesTherapistCriteria(args: {
  therapist: {
    licenseStates?: string[];
    specialties?: string[];
    languages?: string[];
    acceptedInsurance?: string[];
    acceptingNewPatients?: boolean;
    status?: string;
  };
  criteria: {
    state?: string;
    specialties: string[];
    languages: string[];
    insurance: string[];
  };
}) {
  if (args.therapist.status && args.therapist.status !== "active") return false;
  if (args.therapist.acceptingNewPatients === false) return false;

  if (args.criteria.state) {
    const states = args.therapist.licenseStates ?? [];
    if (!states.includes(args.criteria.state)) return false;
  }

  if (args.criteria.specialties.length) {
    const s = new Set(
      (args.therapist.specialties ?? []).map((v) => v.toLowerCase()),
    );
    const wants = args.criteria.specialties.map((v) => v.toLowerCase());
    if (!wants.some((w) => s.has(w))) return false;
  }

  if (args.criteria.languages.length) {
    const s = new Set(
      (args.therapist.languages ?? []).map((v) => v.toLowerCase()),
    );
    const wants = args.criteria.languages.map((v) => v.toLowerCase());
    if (!wants.some((w) => s.has(w))) return false;
  }

  if (args.criteria.insurance.length) {
    const s = new Set(
      (args.therapist.acceptedInsurance ?? []).map((v) => v.toLowerCase()),
    );
    const wants = args.criteria.insurance.map((v) => v.toLowerCase());
    if (!wants.some((w) => s.has(w))) return false;
  }

  return true;
}

async function resolvePatientContext(
  ctx: MutationCtx,
  actorClerkUserId: string,
  targetPatientId?: Id<"patients">,
) {
  const resolved = await resolvePatientIdForActor(
    ctx,
    actorClerkUserId,
    targetPatientId,
    { createIfMissing: true },
  );
  if (!resolved.patientId) {
    throw new ConvexError("No patient context found.");
  }
  return resolved.patientId;
}

async function ensureNoDoubleBook(
  ctx: MutationCtx,
  therapistId: Id<"therapists">,
  startsAt: number,
  endsAt: number,
) {
  const conflicts = await ctx.db
    .query("appointments")
    .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
    .filter((q) => q.lt(q.field("startsAt"), endsAt))
    .filter((q) => q.gt(q.field("endsAt"), startsAt))
    .filter((q) => q.eq(q.field("status"), "scheduled"))
    .collect();

  if (conflicts.length > 0) {
    throw new ConvexError(
      "That time was just booked. Please pick another time.",
    );
  }
}

export const join = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    therapistId: v.optional(v.id("therapists")),
    criteria: v.object({
      state: v.optional(v.string()),
      specialties: v.optional(v.array(v.string())),
      languages: v.optional(v.array(v.string())),
      insurance: v.optional(v.array(v.string())),
      visitType: v.optional(
        v.union(
          v.literal("initial"),
          v.literal("individual"),
          v.literal("family"),
          v.literal("group"),
        ),
      ),
      modality: v.optional(
        v.union(v.literal("telehealth"), v.literal("in_person")),
      ),
    }),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const patientId = await resolvePatientContext(
      ctx,
      args.actorClerkUserId,
      args.targetPatientId,
    );

    const now = Date.now();
    const entryId = await ctx.db.insert("waitlistEntries", {
      patientId,
      clerkUserId: args.actorClerkUserId,
      therapistId: args.therapistId,
      criteria: {
        state: args.criteria.state?.trim() || undefined,
        specialties: normalizeList(args.criteria.specialties),
        languages: normalizeList(args.criteria.languages),
        insurance: normalizeList(args.criteria.insurance),
        visitType:
          (args.criteria.visitType as VisitType | undefined) ?? undefined,
        modality: (args.criteria.modality as Modality | undefined) ?? undefined,
      },
      priority: 1000,
      status: "active",
      note: args.note?.trim().slice(0, 500) || undefined,
      createdAt: now,
      updatedAt: now,
    });

    // Automated re-engagement after 30 days if still active.
    await ctx.scheduler.runAfter(
      30 * 24 * 60 * 60 * 1000,
      api.waitlist.reengageIfStillWaiting,
      { entryId },
    );

    await audit(
      ctx,
      args.actorClerkUserId,
      "waitlist.joined",
      "waitlistEntry",
      entryId,
      {
        therapistId: args.therapistId ?? null,
        criteria: args.criteria,
      },
    );

    return { entryId };
  },
});

export const cancelEntry = mutation({
  args: {
    actorClerkUserId: v.string(),
    entryId: v.id("waitlistEntries"),
  },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw new ConvexError("Waitlist entry not found.");
    if (entry.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Not authorized.");
    if (entry.status !== "active" && entry.status !== "offered") return;

    const now = Date.now();
    await ctx.db.patch(entry._id, {
      status: "cancelled",
      cancelledAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "waitlist.cancelled",
      "waitlistEntry",
      entry._id,
      {},
    );
  },
});

export const myEntries = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    // Most patients will have 0-2 entries; keep it simple.
    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!patient) return [];

    const active = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "active"),
      )
      .collect();
    const offered = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "offered"),
      )
      .collect();
    return [...active, ...offered].sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const myOffers = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!patient) return [];

    const now = Date.now();
    const offers = await ctx.db
      .query("waitlistOffers")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "pending"),
      )
      .collect();

    return offers
      .filter((o) => o.expiresAt > now)
      .sort((a, b) => a.expiresAt - b.expiresAt);
  },
});

export const getMyPosition = query({
  args: { actorClerkUserId: v.string(), entryId: v.id("waitlistEntries") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return null;
    if (entry.clerkUserId !== args.actorClerkUserId) return null;
    if (entry.status !== "active" && entry.status !== "offered") return null;

    // Compute position within the relevant queue (therapist-specific if set).
    const therapistId = entry.therapistId ?? null;
    const queue = therapistId
      ? await ctx.db
          .query("waitlistEntries")
          .withIndex("by_therapist_status_priority", (q) =>
            q.eq("therapistId", therapistId).eq("status", "active"),
          )
          .collect()
      : await ctx.db
          .query("waitlistEntries")
          .withIndex("by_status_priority", (q) => q.eq("status", "active"))
          .collect();

    const sorted = queue.sort(
      (a, b) => a.priority - b.priority || a.createdAt - b.createdAt,
    );
    const idx = sorted.findIndex((e) => e._id === entry._id);
    if (idx < 0) return null;

    return { position: idx + 1, total: sorted.length, therapistId };
  },
});

export const myLatestPosition = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!patient) return null;

    const active = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "active"),
      )
      .collect();
    const offered = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "offered"),
      )
      .collect();

    const all = [...active, ...offered].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
    const entry = all[0];
    if (!entry) return null;

    const therapistId = entry.therapistId ?? null;
    const queue = therapistId
      ? await ctx.db
          .query("waitlistEntries")
          .withIndex("by_therapist_status_priority", (q) =>
            q.eq("therapistId", therapistId).eq("status", "active"),
          )
          .collect()
      : await ctx.db
          .query("waitlistEntries")
          .withIndex("by_status_priority", (q) => q.eq("status", "active"))
          .collect();

    const sorted = queue.sort(
      (a, b) => a.priority - b.priority || a.createdAt - b.createdAt,
    );
    const idx = sorted.findIndex((e) => e._id === entry._id);
    if (idx < 0) return null;

    return {
      entryId: entry._id,
      position: idx + 1,
      total: sorted.length,
      therapistId,
    };
  },
});

export const acceptOffer = mutation({
  args: {
    actorClerkUserId: v.string(),
    offerId: v.id("waitlistOffers"),
    // Optional overrides if the entry left these open.
    visitType: v.optional(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    modality: v.optional(
      v.union(v.literal("telehealth"), v.literal("in_person")),
    ),
    durationMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const offer = await ctx.db.get(args.offerId);
    if (!offer) throw new ConvexError("Offer not found.");
    if (offer.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Not authorized.");
    if (offer.status !== "pending")
      throw new ConvexError("Offer is no longer available.");
    if (offer.expiresAt <= Date.now()) {
      await ctx.db.patch(offer._id, {
        status: "expired",
        respondedAt: Date.now(),
        updatedAt: Date.now(),
      });
      throw new ConvexError("Offer expired.");
    }

    const entry = await ctx.db.get(offer.entryId);
    if (!entry) throw new ConvexError("Waitlist entry not found.");
    if (entry.status !== "active" && entry.status !== "offered")
      throw new ConvexError("Waitlist entry is no longer active.");

    const patientId = await resolvePatientContext(
      ctx,
      args.actorClerkUserId,
      entry.patientId,
    );

    // Final conflict check (race-safe).
    await ensureNoDoubleBook(
      ctx,
      offer.therapistId,
      offer.slotStartsAt,
      offer.slotEndsAt,
    );

    const minutes = Math.max(
      15,
      Math.min(
        180,
        Math.floor(
          args.durationMinutes ??
            (offer.slotEndsAt - offer.slotStartsAt) / (60 * 1000),
        ),
      ),
    );
    const startsAt = offer.slotStartsAt;
    const endsAt = startsAt + minutes * 60 * 1000;

    const appointmentId = await ctx.db.insert("appointments", {
      patientId,
      therapistId: offer.therapistId,
      startsAt,
      endsAt,
      durationMinutes: minutes,
      modality:
        (args.modality as Modality | undefined) ??
        offer.modality ??
        entry.criteria.modality ??
        "telehealth",
      status: "scheduled",
      visitType:
        (args.visitType as VisitType | undefined) ??
        offer.visitType ??
        entry.criteria.visitType ??
        "individual",
      bookedByClerkUserId: args.actorClerkUserId,
      confirmationEmailStatus: "pending",
      confirmationSmsStatus: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Schedule reminders for the booked appointment.
    await ctx.scheduler.runAfter(0, api.reminders.scheduleForAppointment, {
      appointmentId,
    });
    await ctx.scheduler.runAfter(
      0,
      api.noShowPredictions.computeForAppointment,
      { appointmentId },
    );

    const now = Date.now();
    await ctx.db.patch(offer._id, {
      status: "accepted",
      respondedAt: now,
      appointmentId,
      updatedAt: now,
    });
    await ctx.db.patch(entry._id, {
      status: "booked",
      fulfilledAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "waitlist.offer.accepted",
      "waitlistOffer",
      offer._id,
      {
        entryId: entry._id,
        appointmentId,
      },
    );

    return { appointmentId };
  },
});

export const declineOffer = mutation({
  args: {
    actorClerkUserId: v.string(),
    offerId: v.id("waitlistOffers"),
  },
  handler: async (ctx, args) => {
    const offer = await ctx.db.get(args.offerId);
    if (!offer) throw new ConvexError("Offer not found.");
    if (offer.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Not authorized.");
    if (offer.status !== "pending") return;

    const now = Date.now();
    await ctx.db.patch(offer._id, {
      status: "declined",
      respondedAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "waitlist.offer.declined",
      "waitlistOffer",
      offer._id,
      {},
    );

    // Move to next patient for this slot.
    await ctx.scheduler.runAfter(0, api.waitlist.offerNextForSlot, {
      therapistId: offer.therapistId,
      startsAt: offer.slotStartsAt,
      endsAt: offer.slotEndsAt,
      previousOfferSequence: offer.offerSequence,
    });
  },
});

export const offerNextForSlot = mutation({
  args: {
    therapistId: v.id("therapists"),
    startsAt: v.number(),
    endsAt: v.number(),
    previousOfferSequence: v.optional(v.number()),
    // Optional: create offers only for entries targeting this therapist. Used for “schedule expansion” manual trigger.
    therapistOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    // If the slot got booked already, do nothing.
    const existingConflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.lt(q.field("startsAt"), args.endsAt))
      .filter((q) => q.gt(q.field("endsAt"), args.startsAt))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();
    if (existingConflicts.length > 0) return;

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist) return;

    const alreadyOffered = await ctx.db
      .query("waitlistOffers")
      .withIndex("by_slot", (q) =>
        q.eq("therapistId", args.therapistId).eq("slotStartsAt", args.startsAt),
      )
      .collect();

    const offeredEntryIds = new Set(alreadyOffered.map((o) => o.entryId));

    // Consider therapist-specific entries first, then “any therapist” entries that match.
    const therapistSpecific = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_therapist_status_priority", (q) =>
        q.eq("therapistId", args.therapistId).eq("status", "active"),
      )
      .collect();

    const anyTherapist = args.therapistOnly
      ? []
      : await ctx.db
          .query("waitlistEntries")
          .withIndex("by_status_priority", (q) => q.eq("status", "active"))
          .collect();

    const candidates = [
      ...therapistSpecific,
      ...anyTherapist.filter((e) => !e.therapistId),
    ]
      .filter((e) => !offeredEntryIds.has(e._id))
      .filter((e) => {
        if (!e.therapistId) {
          return matchesTherapistCriteria({
            therapist: {
              licenseStates: therapist.licenseStates,
              specialties: therapist.specialties,
              languages: therapist.languages,
              acceptedInsurance: therapist.acceptedInsurance,
              acceptingNewPatients: therapist.acceptingNewPatients,
              status: therapist.status,
            },
            criteria: {
              state: e.criteria.state ?? undefined,
              specialties: e.criteria.specialties ?? [],
              languages: e.criteria.languages ?? [],
              insurance: e.criteria.insurance ?? [],
            },
          });
        }
        return true;
      })
      .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

    const next = candidates[0];
    if (!next) return;

    const sequence = (args.previousOfferSequence ?? -1) + 1;
    const expiresAt = now + 30 * 60 * 1000;

    const offerId = await ctx.db.insert("waitlistOffers", {
      entryId: next._id,
      patientId: next.patientId,
      clerkUserId: next.clerkUserId,
      therapistId: args.therapistId,
      slotStartsAt: args.startsAt,
      slotEndsAt: args.endsAt,
      visitType: next.criteria.visitType ?? undefined,
      modality: next.criteria.modality ?? undefined,
      status: "pending",
      offerSequence: sequence,
      expiresAt,
      createdAt: now,
      updatedAt: now,
      delivery: {
        emailStatus: "pending",
        smsStatus: "pending",
        pushStatus: "pending",
      },
    });

    await ctx.db.patch(next._id, {
      status: "offered",
      offeredAt: now,
      updatedAt: now,
    });

    // Expire after 30 minutes and roll down the list automatically.
    await ctx.scheduler.runAfter(
      30 * 60 * 1000,
      api.waitlist.expireOfferIfNeeded,
      { offerId },
    );

    // Best-effort notifications.
    await ctx.scheduler.runAfter(0, api.waitlist.sendOfferNotifications, {
      offerId,
    });
  },
});

export const expireOfferIfNeeded = mutation({
  args: { offerId: v.id("waitlistOffers") },
  handler: async (ctx, args) => {
    const offer = await ctx.db.get(args.offerId);
    if (!offer) return;
    if (offer.status !== "pending") return;
    const now = Date.now();
    if (offer.expiresAt > now) return;

    await ctx.db.patch(offer._id, {
      status: "expired",
      respondedAt: now,
      updatedAt: now,
    });

    // Move to next patient for this slot.
    await ctx.scheduler.runAfter(0, api.waitlist.offerNextForSlot, {
      therapistId: offer.therapistId,
      startsAt: offer.slotStartsAt,
      endsAt: offer.slotEndsAt,
      previousOfferSequence: offer.offerSequence,
    });
  },
});

export const reengageIfStillWaiting = mutation({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return;
    if (entry.status !== "active" && entry.status !== "offered") return;

    await ctx.scheduler.runAfter(0, api.waitlist.sendReengagement, {
      entryId: entry._id,
    });
  },
});

export const reengagementPayload = query({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return null;
    if (entry.status !== "active" && entry.status !== "offered") return null;

    const appUser = await getAppUser(ctx, entry.clerkUserId);
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", entry.clerkUserId),
      )
      .unique();

    const baseUrl =
      process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
    const url = baseUrl ? `${baseUrl}/patient/waitlist` : undefined;

    return {
      entryId: entry._id,
      clerkUserId: entry.clerkUserId,
      firstName: appUser?.firstName ?? null,
      email: appUser?.email ?? null,
      phone: settings?.phone ?? null,
      url: url ?? null,
    };
  },
});

export const recordReengagementDelivery = mutation({
  args: {
    entryId: v.id("waitlistEntries"),
    clerkUserId: v.string(),
    emailStatus: v.string(),
    smsStatus: v.string(),
    pushStatus: v.string(),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: args.clerkUserId,
      action: "waitlist.notification.sent",
      resourceType: "waitlistEntry",
      resourceId: args.entryId,
      metadata: JSON.stringify({
        kind: "reengagement",
        channels: {
          emailStatus: args.emailStatus,
          smsStatus: args.smsStatus,
          pushStatus: args.pushStatus,
        },
        lastError: args.lastError ?? null,
      }),
      createdAt: Date.now(),
    });
  },
});

export const offerNotificationPayload = query({
  args: { offerId: v.id("waitlistOffers") },
  handler: async (ctx, args) => {
    const offer = await ctx.db.get(args.offerId);
    if (!offer) return null;
    if (offer.status !== "pending") return null;

    const appUser = await getAppUser(ctx, offer.clerkUserId);
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", offer.clerkUserId),
      )
      .unique();

    const therapist = await ctx.db.get(offer.therapistId);
    const therapistName = therapist?.displayName ?? "your therapist";

    const baseUrl =
      process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
    const offerUrl = baseUrl ? `${baseUrl}/patient/waitlist` : undefined;

    return {
      offerId: offer._id,
      clerkUserId: offer.clerkUserId,
      therapistName,
      slotStartsAt: offer.slotStartsAt,
      expiresAt: offer.expiresAt,
      email: appUser?.email ?? null,
      phone: settings?.phone ?? null,
      offerUrl: offerUrl ?? null,
      delivery: offer.delivery ?? null,
    };
  },
});

export const recordOfferDelivery = mutation({
  args: {
    offerId: v.id("waitlistOffers"),
    clerkUserId: v.string(),
    emailStatus: v.string(),
    smsStatus: v.string(),
    pushStatus: v.string(),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("auditEvents", {
      actorId: args.clerkUserId,
      action: "waitlist.notification.sent",
      resourceType: "waitlistOffer",
      resourceId: args.offerId,
      metadata: JSON.stringify({
        kind: "offer",
        channels: {
          emailStatus: args.emailStatus,
          smsStatus: args.smsStatus,
          pushStatus: args.pushStatus,
        },
        lastError: args.lastError ?? null,
      }),
      createdAt: now,
    });

    const offer = await ctx.db.get(args.offerId);
    if (!offer) return;
    await ctx.db.patch(offer._id, {
      delivery: {
        emailStatus: args.emailStatus,
        smsStatus: args.smsStatus,
        pushStatus: args.pushStatus,
        lastError: args.lastError,
      },
      updatedAt: now,
    });
  },
});

export const sendReengagement = action({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(api.waitlist.reengagementPayload, {
      entryId: args.entryId,
    });
    if (!payload) return;

    const subject = "Checking in on your waitlist request";
    const text = `Hi${payload.firstName ? ` ${payload.firstName}` : ""} — you’ve been on the waitlist for a bit. If you still want care, you can review your waitlist status here: ${payload.url ?? "(open the app)"}`;

    const resendKey = process.env.RESEND_API_KEY;
    const email = payload.email ?? undefined;
    const phone = payload.phone ?? undefined;

    let emailStatus = "skipped";
    let smsStatus = "skipped";
    const pushStatus = "in_app";
    let lastError: string | undefined;

    try {
      if (resendKey && email) {
        const { Resend } = await import("resend");
        const resend = new Resend(resendKey);
        await resend.emails.send({
          from:
            process.env.APPOINTMENT_FROM_EMAIL ??
            "Teletherapy <onboarding@resend.dev>",
          to: email,
          subject,
          text,
        });
        emailStatus = "sent";
      }
    } catch (err) {
      emailStatus = "failed";
      lastError = err instanceof Error ? err.message : "Email failed";
    }

    try {
      const twilioSid = process.env.TWILIO_ACCOUNT_SID;
      const twilioToken = process.env.TWILIO_AUTH_TOKEN;
      const twilioFrom = process.env.TWILIO_PHONE_NUMBER;
      const twilioMessagingServiceSid =
        process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (
        twilioSid &&
        twilioToken &&
        (twilioFrom || twilioMessagingServiceSid) &&
        phone
      ) {
        const basic = toBasicAuth(twilioSid, twilioToken);
        const params = new URLSearchParams();
        params.set("To", phone);
        params.set("Body", text);
        if (twilioMessagingServiceSid) {
          params.set("MessagingServiceSid", twilioMessagingServiceSid);
        } else if (twilioFrom) {
          params.set("From", twilioFrom);
        }
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${basic}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: params.toString(),
          },
        );
        if (!resp.ok) throw new Error(`Twilio SMS failed with ${resp.status}`);
        smsStatus = "sent";
      }
    } catch (err) {
      smsStatus = "failed";
      lastError = err instanceof Error ? err.message : "SMS failed";
    }

    await ctx.runMutation(api.waitlist.recordReengagementDelivery, {
      entryId: payload.entryId,
      clerkUserId: payload.clerkUserId,
      emailStatus,
      smsStatus,
      pushStatus,
      lastError,
    });
  },
});

export const sendOfferNotifications = action({
  args: { offerId: v.id("waitlistOffers") },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(api.waitlist.offerNotificationPayload, {
      offerId: args.offerId,
    });
    if (!payload) return;

    const prettyTime = DateTime.fromMillis(payload.slotStartsAt, {
      zone: "utc",
    }).toLocaleString(DateTime.DATETIME_MED);
    const subject = `A therapy appointment just opened up (${payload.therapistName})`;
    const text =
      `Good news — a slot with ${payload.therapistName} opened up for ${prettyTime}. You have 30 minutes to accept it. ${payload.offerUrl ?? ""}`.trim();

    const resendKey = process.env.RESEND_API_KEY;
    const email = payload.email ?? undefined;
    const phone = payload.phone ?? undefined;

    let emailStatus = "skipped";
    let smsStatus = "skipped";
    const pushStatus = "in_app";
    let lastError: string | undefined;

    try {
      if (resendKey && email) {
        const { Resend } = await import("resend");
        const resend = new Resend(resendKey);
        await resend.emails.send({
          from:
            process.env.APPOINTMENT_FROM_EMAIL ??
            "Teletherapy <onboarding@resend.dev>",
          to: email,
          subject,
          text,
        });
        emailStatus = "sent";
      }
    } catch (err) {
      emailStatus = "failed";
      lastError = err instanceof Error ? err.message : "Email failed";
    }

    try {
      const twilioSid = process.env.TWILIO_ACCOUNT_SID;
      const twilioToken = process.env.TWILIO_AUTH_TOKEN;
      const twilioFrom = process.env.TWILIO_PHONE_NUMBER;
      const twilioMessagingServiceSid =
        process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (
        twilioSid &&
        twilioToken &&
        (twilioFrom || twilioMessagingServiceSid) &&
        phone
      ) {
        const basic = toBasicAuth(twilioSid, twilioToken);
        const params = new URLSearchParams();
        params.set("To", phone);
        params.set("Body", text);
        if (twilioMessagingServiceSid) {
          params.set("MessagingServiceSid", twilioMessagingServiceSid);
        } else if (twilioFrom) {
          params.set("From", twilioFrom);
        }

        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${basic}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: params.toString(),
          },
        );

        if (!resp.ok) {
          throw new Error(`Twilio SMS failed with ${resp.status}`);
        }
        smsStatus = "sent";
      }
    } catch (err) {
      smsStatus = "failed";
      lastError = err instanceof Error ? err.message : "SMS failed";
    }

    await ctx.runMutation(api.waitlist.recordOfferDelivery, {
      offerId: payload.offerId,
      clerkUserId: payload.clerkUserId,
      emailStatus,
      smsStatus,
      pushStatus,
      lastError,
    });
  },
});

export const adminList = query({
  args: { actorClerkUserId: v.string(), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (actor.role !== "admin" && actor.role !== "supervisor") return [];

    const status =
      args.status === "active" || args.status === "offered"
        ? args.status
        : "active";
    const entries = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_status_priority", (q) => q.eq("status", status))
      .collect();

    return entries.sort(
      (a, b) => a.priority - b.priority || a.createdAt - b.createdAt,
    );
  },
});

export const adminSetPriority = mutation({
  args: {
    actorClerkUserId: v.string(),
    entryId: v.id("waitlistEntries"),
    priority: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw new ConvexError("Waitlist entry not found.");

    const now = Date.now();
    await ctx.db.patch(entry._id, {
      priority: Math.max(0, Math.min(1_000_000, Math.floor(args.priority))),
      note: args.note?.trim().slice(0, 500) || entry.note,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "waitlist.priority.changed",
      "waitlistEntry",
      entry._id,
      {
        priority: args.priority,
        note: args.note ?? null,
      },
    );
  },
});

// Manual helper to simulate “schedule expansion”: staff can call this after adding new availability.
export const staffOfferNextForTherapist = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    startsAt: v.number(),
    endsAt: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    await ctx.scheduler.runAfter(0, api.waitlist.offerNextForSlot, {
      therapistId: args.therapistId,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      therapistOnly: true,
      previousOfferSequence: -1,
    });
  },
});

// NOTE: this import must be last to avoid circulars in bundling.
import { api } from "./_generated/api";
