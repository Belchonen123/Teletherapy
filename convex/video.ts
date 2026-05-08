import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  actorArgs,
  resolveActor,
  type AppRole,
} from "./_lib/actor";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveRole(actorRole: string, devRole?: AppRole): AppRole {
  return devRole ?? (actorRole as AppRole);
}

function isPrivilegedStaff(role: AppRole) {
  return role === "supervisor" || role === "admin";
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
  devRole?: AppRole,
) {
  const appUser = await getAppUser(ctx, clerkUserId);
  if (!appUser || appUser.deletedAt) return null;
  const role = devRole ?? (appUser.role as AppRole);
  if (!isStaff(role)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role, therapistId: byClerk._id };

  if (appUser.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail) return { role, therapistId: byEmail._id };
  }
  return { role, therapistId: null };
}

async function resolvePatientIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  targetPatientId?: Id<"patients">,
) {
  const actor = await getAppUser(ctx, clerkUserId);

  if (targetPatientId) {
    const target = await ctx.db.get(targetPatientId);
    if (!target) return null;

    if (
      target.clerkUserId === clerkUserId ||
      (Boolean(actor?.email) && target.email === actor?.email)
    ) {
      return target._id;
    }
    return null;
  }

  const patient = await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  return patient?._id ?? null;
}

const CONSENT_VERSION = "telehealth_video_v1_2026-05-07";

export const consentText = query({
  args: {},
  handler: async () => {
    return {
      version: CONSENT_VERSION,
      title: "Telehealth session consent",
      body: "This session uses secure telehealth video. By joining, you consent to communicate with your clinician by audio/video, understand the limits of telehealth, and agree to participate from a private location when possible. If you are in immediate danger, call 911.",
    };
  },
});

export const getOrCreateSessionForAppointment = mutation({
  args: {
    ...actorArgs,
    appointmentId: v.id("appointments"),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const actor = await resolveActor(ctx, args);
    if (!actor) throw new ConvexError("Not authorized.");

    const patient = await ctx.db.get(appt.patientId);
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );

    const role = actor.role;
    const isPatient =
      patient?.clerkUserId === args.actorClerkUserId ||
      (Boolean(actor.email) && patient?.email === actor.email);
    const isTherapist =
      therapist?.therapistId && appt.therapistId === therapist.therapistId;
    if (!isPatient && !isTherapist && !isPrivilegedStaff(role)) {
      throw new ConvexError("Not authorized.");
    }

    const existing = await ctx.db
      .query("sessions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .unique();

    if (existing) return existing._id;

    const now = Date.now();
    const sessionId = await ctx.db.insert("sessions", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      status: "pending",
      consentVersion: CONSENT_VERSION,
      createdAt: now,
      updatedAt: now,
    });

    return sessionId;
  },
});

export const recordConsent = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    consentVersion: v.string(),
    agreed: v.boolean(),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    if (!args.agreed) throw new ConvexError("Consent required.");
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const now = Date.now();
    const role = effectiveRole(actor.role, args.devRole);

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    if (
      !isStaff(role) &&
      patientId &&
      patientId === session.patientId &&
      patientId === appt.patientId
    ) {
      await ctx.db.patch(session._id, {
        consentVersion: args.consentVersion,
        patientConsentedAt: now,
        updatedAt: now,
      });
      return;
    }

    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (
      !isPrivilegedStaff(role) &&
      (!therapist?.therapistId ||
        therapist.therapistId !== session.therapistId ||
        therapist.therapistId !== appt.therapistId)
    ) {
      throw new ConvexError("Not authorized.");
    }

    await ctx.db.patch(session._id, {
      consentVersion: args.consentVersion,
      therapistConsentedAt: now,
      updatedAt: now,
    });
  },
});

export const markVideoJoin = mutation({
  args: {
    ...actorArgs,
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const now = Date.now();

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    if (patientId && patientId === session.patientId && patientId === appt.patientId) {
      const patch: Record<string, unknown> = {
        patientJoinedAt: now,
        // Any (re)join forces recording consent re-capture for both parties.
        patientRecordingConsentedAt: undefined,
        therapistRecordingConsentedAt: undefined,
        updatedAt: now,
      };
      const after = await ctx.db.get(session._id);
      if (!after?.startedAt && after?.therapistJoinedAt) {
        patch.startedAt = now;
        patch.status =
          after.status === "pending" ? "in_progress" : after.status;
        if (!after.crisisMonitorStartedAt) {
          patch.crisisMonitorStartedAt = now;
          patch.lastCrisisScanAt = now;
        }
      }
      await ctx.db.patch(session._id, patch);
      if (
        !after?.startedAt &&
        after?.therapistJoinedAt &&
        !after?.crisisMonitorStartedAt
      ) {
        await ctx.scheduler.runAfter(30_000, api.crisis.monitorTick, {
          sessionId: session._id,
        });
      }
      await ctx.db.insert("auditEvents", {
        actorId: args.actorClerkUserId,
        action: "session.join",
        resourceType: "session",
        resourceId: String(session._id),
        metadata: JSON.stringify({ role: "patient" }),
        createdAt: now,
      });
      return;
    }

    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (
      !therapist?.therapistId ||
      therapist.therapistId !== session.therapistId ||
      therapist.therapistId !== appt.therapistId
    ) {
      throw new ConvexError("Not authorized.");
    }

    const patch: Record<string, unknown> = {
      therapistJoinedAt: now,
      patientRecordingConsentedAt: undefined,
      therapistRecordingConsentedAt: undefined,
      updatedAt: now,
    };
    const after = await ctx.db.get(session._id);
    if (!after?.startedAt && after?.patientJoinedAt) {
      patch.startedAt = now;
      patch.status = after.status === "pending" ? "in_progress" : after.status;
      if (!after.crisisMonitorStartedAt) {
        patch.crisisMonitorStartedAt = now;
        patch.lastCrisisScanAt = now;
      }
    }
    await ctx.db.patch(session._id, patch);
    if (
      !after?.startedAt &&
      after?.patientJoinedAt &&
      !after?.crisisMonitorStartedAt
    ) {
      await ctx.scheduler.runAfter(30_000, api.crisis.monitorTick, {
        sessionId: session._id,
      });
    }
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "session.join",
      resourceType: "session",
      resourceId: String(session._id),
      metadata: JSON.stringify({ role: "staff" }),
      createdAt: now,
    });
  },
});

// Internal helper for server-side scheduled jobs (no actor / auth checks).
export const getSessionStatusBySessionIdInternal = query({
  args: { sessionId: v.id("sessions"), internalJobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (expected) {
      if (!args.internalJobKey || args.internalJobKey !== expected) return null;
    } else {
      // If no key is configured, do not expose this query.
      return null;
    }
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    return session;
  },
});

export const markVideoLeave = mutation({
  args: {
    ...actorArgs,
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    const isPatient = Boolean(patientId && patientId === session.patientId);
    const isTherapist = Boolean(
      therapist?.therapistId && therapist.therapistId === session.therapistId,
    );
    if (!isPatient && !isTherapist) throw new ConvexError("Not authorized.");

    const now = Date.now();
    const patch: Record<string, unknown> = { updatedAt: now };
    // Set endedAt when staff leaves or when already past scheduled end; patient leave alone doesn't end it.
    if (isTherapist) {
      patch.endedAt = session.endedAt ?? now;
      patch.status =
        session.status === "in_progress" ? "completed" : session.status;
    }

    await ctx.db.patch(session._id, patch);

    if (isTherapist) {
      // Schedule patient feedback request 30 minutes after end.
      await ctx.scheduler.runAt(
        now + 30 * 60 * 1000,
        api.feedback.sendSessionFeedbackRequest,
        {
          sessionId: session._id,
        },
      );
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "session.leave",
      resourceType: "session",
      resourceId: String(session._id),
      metadata: JSON.stringify({ role: isTherapist ? "staff" : "patient" }),
      createdAt: now,
    });
  },
});

export const getSessionStatus = query({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const session = await ctx.db
      .query("sessions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .unique();

    if (!session) return null;

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    const role = effectiveRole(actor.role, args.devRole);
    const isPatient = Boolean(patientId && session.patientId === patientId);
    const isTherapist =
      therapist?.therapistId && session.therapistId === therapist.therapistId;
    if (!isPatient && !isTherapist && !isPrivilegedStaff(role)) return null;

    const therapistRow = await ctx.db.get(session.therapistId);
    return {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      patientId: session.patientId,
      therapistId: session.therapistId,
      therapistDisplayName: therapistRow?.displayName ?? "Therapist",
      therapistCredentials: therapistRow?.credentials ?? "",
      consentVersion: session.consentVersion ?? CONSENT_VERSION,
      patientConsentedAt: session.patientConsentedAt ?? null,
      therapistConsentedAt: session.therapistConsentedAt ?? null,
      canJoin: Boolean(
        session.patientConsentedAt && session.therapistConsentedAt,
      ),
      waitingRoomStatus: session.waitingRoomStatus ?? "not_waiting",
      waitingSince: session.waitingSince ?? null,
      admittedAt: session.admittedAt ?? null,
      leftWaitingRoomAt: session.leftWaitingRoomAt ?? null,
      waitingStatusMessage: session.waitingStatusMessage ?? null,
      patientJoinedAt: session.patientJoinedAt ?? null,
      therapistJoinedAt: session.therapistJoinedAt ?? null,
      patientRecordingConsentedAt: session.patientRecordingConsentedAt ?? null,
      therapistRecordingConsentedAt:
        session.therapistRecordingConsentedAt ?? null,
      recordingActive: session.recordingActive ?? false,
      recordingStartedAt: session.recordingStartedAt ?? null,
      recordingStoppedAt: session.recordingStoppedAt ?? null,
      recordingExpiresAt: session.recordingExpiresAt ?? null,
      callMode: session.callMode ?? "video",
      callModeUpdatedAt: session.callModeUpdatedAt ?? null,
      transcriptionEnabled: session.transcriptionEnabled ?? false,
      patientTranscriptionConsentedAt:
        session.patientTranscriptionConsentedAt ?? null,
      therapistTranscriptionConsentedAt:
        session.therapistTranscriptionConsentedAt ?? null,
      transcriptionStartedAt: session.transcriptionStartedAt ?? null,
      transcriptionStoppedAt: session.transcriptionStoppedAt ?? null,
      scheduledStartsAt: appt.startsAt,
      scheduledEndsAt: appt.endsAt,
      extendedUntil: session.extendedUntil ?? null,
      dailyRoomUrl: session.dailyRoomUrl ?? null,
      status: session.status,
    };
  },
});

export const getSessionInternal = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) return null;
    return {
      sessionId: session._id,
      appointmentId: String(session.appointmentId),
      endsAt: appt.endsAt,
      dailyRoomName: session.dailyRoomName ?? null,
      dailyRoomUrl: session.dailyRoomUrl ?? null,
    };
  },
});

export const saveDailyRoom = mutation({
  args: {
    sessionId: v.id("sessions"),
    roomName: v.string(),
    roomUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");
    await ctx.db.patch(session._id, {
      dailyRoomName: args.roomName,
      dailyRoomUrl: args.roomUrl,
      updatedAt: Date.now(),
    });
  },
});

export const sessionForToken = query({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) return null;

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    const role = effectiveRole(actor.role, args.devRole);
    const isPatient = Boolean(patientId && patientId === session.patientId);
    const isTherapist =
      therapist?.therapistId && therapist.therapistId === session.therapistId;
    const privilegedStaff = isPrivilegedStaff(role);
    if (!isPatient && !isTherapist && !privilegedStaff) return null;
    const actorRole =
      isTherapist || privilegedStaff
        ? ("therapist" as const)
        : ("patient" as const);

    return {
      canJoin:
        actorRole === "therapist"
          ? Boolean(session.therapistConsentedAt)
          : Boolean(session.patientConsentedAt),
      admitted: (session.waitingRoomStatus ?? "not_waiting") === "admitted",
      actorRole,
      displayName: isTherapist || privilegedStaff
        ? (actor.firstName ?? "Therapist")
        : (actor.firstName ?? "Patient"),
    };
  },
});

export const getSessionStatusBySessionId = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) return null;

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const isPatient = Boolean(patientId && session.patientId === patientId);
    const isTherapist =
      therapist?.therapistId && session.therapistId === therapist.therapistId;
    if (!isPatient && !isTherapist) return null;

    const therapistRow = await ctx.db.get(session.therapistId);
    return {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      patientId: session.patientId,
      therapistId: session.therapistId,
      therapistDisplayName: therapistRow?.displayName ?? "Therapist",
      therapistCredentials: therapistRow?.credentials ?? "",
      consentVersion: session.consentVersion ?? CONSENT_VERSION,
      patientConsentedAt: session.patientConsentedAt ?? null,
      therapistConsentedAt: session.therapistConsentedAt ?? null,
      canJoin: Boolean(
        session.patientConsentedAt && session.therapistConsentedAt,
      ),
      waitingRoomStatus: session.waitingRoomStatus ?? "not_waiting",
      waitingSince: session.waitingSince ?? null,
      admittedAt: session.admittedAt ?? null,
      leftWaitingRoomAt: session.leftWaitingRoomAt ?? null,
      waitingStatusMessage: session.waitingStatusMessage ?? null,
      patientJoinedAt: session.patientJoinedAt ?? null,
      therapistJoinedAt: session.therapistJoinedAt ?? null,
      patientRecordingConsentedAt: session.patientRecordingConsentedAt ?? null,
      therapistRecordingConsentedAt:
        session.therapistRecordingConsentedAt ?? null,
      recordingActive: session.recordingActive ?? false,
      recordingStartedAt: session.recordingStartedAt ?? null,
      recordingStoppedAt: session.recordingStoppedAt ?? null,
      recordingExpiresAt: session.recordingExpiresAt ?? null,
      callMode: session.callMode ?? "video",
      callModeUpdatedAt: session.callModeUpdatedAt ?? null,
      transcriptionEnabled: session.transcriptionEnabled ?? false,
      patientTranscriptionConsentedAt:
        session.patientTranscriptionConsentedAt ?? null,
      therapistTranscriptionConsentedAt:
        session.therapistTranscriptionConsentedAt ?? null,
      transcriptionStartedAt: session.transcriptionStartedAt ?? null,
      transcriptionStoppedAt: session.transcriptionStoppedAt ?? null,
      scheduledStartsAt: appt.startsAt,
      scheduledEndsAt: appt.endsAt,
      extendedUntil: session.extendedUntil ?? null,
      dailyRoomUrl: session.dailyRoomUrl ?? null,
      status: session.status,
    };
  },
});

export const extendSession = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    extendMinutes: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Only staff can extend sessions.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (
      !therapist?.therapistId ||
      therapist.therapistId !== session.therapistId
    )
      throw new ConvexError("Not authorized.");

    const mins = Math.max(1, Math.min(30, Math.floor(args.extendMinutes)));
    const base = session.extendedUntil ?? appt.endsAt;
    const extendedUntil = base + mins * 60 * 1000;

    const now = Date.now();
    await ctx.db.patch(session._id, {
      extendedUntil,
      extensionReason: args.reason.trim().slice(0, 500),
      extendedByClerkUserId: args.actorClerkUserId,
      extendedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "session.extended",
      resourceType: "session",
      resourceId: String(session._id),
      metadata: JSON.stringify({ extendMinutes: mins, extendedUntil }).slice(
        0,
        5000,
      ),
      createdAt: now,
    });

    return { extendedUntil };
  },
});

// Persistent in-session chat
export const listMessages = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return [];

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const isPatient = Boolean(patientId && patientId === session.patientId);
    const isTherapist =
      therapist?.therapistId && therapist.therapistId === session.therapistId;
    if (!isPatient && !isTherapist) return [];

    return await ctx.db
      .query("sessionMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("asc")
      .take(200);
  },
});

export const sendMessage = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const isPatient = Boolean(patientId && patientId === session.patientId);
    const isTherapist =
      therapist?.therapistId && therapist.therapistId === session.therapistId;
    if (!isPatient && !isTherapist) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.insert("sessionMessages", {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      senderClerkUserId: args.actorClerkUserId,
      senderRole: isTherapist ? "therapist" : "patient",
      body: args.body.trim().slice(0, 2000),
      createdAt: now,
    });
  },
});

export const setCallMode = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    mode: v.union(v.literal("video"), v.literal("audio_only")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const isPatient = Boolean(
      patientId &&
        patientId === session.patientId &&
        patientId === appt.patientId,
    );
    const isTherapist = Boolean(
      therapist?.therapistId &&
      therapist.therapistId === session.therapistId &&
      therapist.therapistId === appt.therapistId,
    );
    if (!isPatient && !isTherapist) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.patch(session._id, {
      callMode: args.mode,
      callModeUpdatedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "call_mode.changed",
      resourceType: "session",
      resourceId: String(session._id),
      metadata: JSON.stringify({ mode: args.mode }).slice(0, 5000),
      createdAt: now,
    });
  },
});

// Waiting room + admit flow
export const startWaitingRoom = mutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    if (
      !patientId ||
      patientId !== session.patientId ||
      patientId !== appt.patientId
    ) {
      throw new ConvexError("Not authorized.");
    }

    if (!session.patientConsentedAt) throw new ConvexError("Consent required.");

    const now = Date.now();
    const nextStatus =
      session.waitingRoomStatus === "admitted" ? "admitted" : "waiting";

    await ctx.db.patch(session._id, {
      waitingRoomStatus: nextStatus,
      waitingSince: session.waitingSince ?? now,
      leftWaitingRoomAt: undefined,
      waitingStatusMessage:
        session.waitingStatusMessage ??
        "Your therapist will admit you shortly.",
      updatedAt: now,
    });
  },
});

export const leaveWaitingRoom = mutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
      session.patientId,
    );
    if (
      !patientId ||
      patientId !== session.patientId ||
      patientId !== appt.patientId
    ) {
      throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    await ctx.db.patch(session._id, {
      waitingRoomStatus: "left",
      leftWaitingRoomAt: now,
      updatedAt: now,
    });
  },
});

export const admitFromWaitingRoom = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const role = effectiveRole(actor.role, args.devRole);
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (
      !isPrivilegedStaff(role) &&
      (!therapist?.therapistId ||
        therapist.therapistId !== session.therapistId ||
        therapist.therapistId !== appt.therapistId)
    ) {
      throw new ConvexError("Not authorized.");
    }

    if (!session.patientConsentedAt || !session.therapistConsentedAt) {
      throw new ConvexError("Consent required.");
    }

    const now = Date.now();
    await ctx.db.patch(session._id, {
      waitingRoomStatus: "admitted",
      admittedAt: session.admittedAt ?? now,
      status: session.status === "pending" ? "in_progress" : session.status,
      updatedAt: now,
    });
  },
});

export const updateWaitingStatusMessage = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    message: v.string(),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const role = effectiveRole(actor.role, args.devRole);
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (
      !isPrivilegedStaff(role) &&
      (!therapist?.therapistId ||
        therapist.therapistId !== session.therapistId ||
        therapist.therapistId !== appt.therapistId)
    ) {
      throw new ConvexError("Not authorized.");
    }

    await ctx.db.patch(session._id, {
      waitingStatusMessage: args.message.trim().slice(0, 200),
      updatedAt: Date.now(),
    });
  },
});

export const listWaitingForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];

    const role = effectiveRole(actor.role, args.devRole);
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapist?.therapistId && !isPrivilegedStaff(role)) return [];

    const rows = isPrivilegedStaff(role)
      ? await ctx.db
          .query("sessions")
          .filter((q) => q.eq(q.field("waitingRoomStatus"), "waiting"))
          .take(20)
      : therapist?.therapistId
        ? await ctx.db
            .query("sessions")
            .withIndex("by_therapist_waiting", (q) =>
              q
                .eq("therapistId", therapist.therapistId)
                .eq("waitingRoomStatus", "waiting"),
            )
            .order("asc")
            .take(20)
        : [];

    const out = [];
    for (const row of rows) {
      const appt = await ctx.db.get(row.appointmentId);
      const patient = await ctx.db.get(row.patientId);
      if (!appt || !patient) continue;
      out.push({
        sessionId: row._id,
        appointmentId: row.appointmentId,
        patientDisplayName: patient.displayName ?? "Patient",
        startsAt: appt.startsAt,
        waitingSince: row.waitingSince ?? row.updatedAt,
      });
    }

    out.sort((a, b) => (a.waitingSince ?? 0) - (b.waitingSince ?? 0));
    return out;
  },
});

// Note: actions that call external video APIs live in convex/videoRooms.ts.
