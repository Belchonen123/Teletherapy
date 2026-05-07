import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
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
  const appUser = await getAppUser(ctx, clerkUserId);
  if (!appUser || appUser.deletedAt) return null;
  if (!isStaff(appUser.role as AppRole)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk)
    return { role: appUser.role as AppRole, therapistId: byClerk._id };

  if (appUser.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail)
      return { role: appUser.role as AppRole, therapistId: byEmail._id };
  }
  return { role: appUser.role as AppRole, therapistId: null };
}

async function resolvePatientIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const patient = await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  return patient?._id ?? null;
}

async function assertCanAccessSession(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  sessionId: Id<"sessions">,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

  const session = await ctx.db.get(sessionId);
  if (!session) throw new ConvexError("Session not found.");

  const appt = await ctx.db.get(session.appointmentId);
  if (!appt) throw new ConvexError("Appointment not found.");

  const patientId = await resolvePatientIdForActor(ctx, actorClerkUserId);
  const therapist = await resolveTherapistIdForActor(ctx, actorClerkUserId);
  const isPatient =
    actor.role === "patient" &&
    patientId &&
    patientId === session.patientId &&
    patientId === appt.patientId;
  const isTherapist = Boolean(
    therapist?.therapistId &&
    therapist.therapistId === session.therapistId &&
    therapist.therapistId === appt.therapistId,
  );
  if (!isPatient && !isTherapist) throw new ConvexError("Not authorized.");

  return {
    actorRole: actor.role as AppRole,
    session,
    appt,
    patientId,
    therapist,
  };
}

export const recordTranscriptionConsent = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    agreed: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!args.agreed) throw new ConvexError("Consent required.");
    const { actorRole, session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    const now = Date.now();

    if (actorRole === "patient") {
      await ctx.db.patch(session._id, {
        patientTranscriptionConsentedAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(session._id, {
        therapistTranscriptionConsentedAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action:
        actorRole === "patient"
          ? "transcription_consent.patient"
          : "transcription_consent.staff",
      resourceType: "session",
      resourceId: String(session._id),
      createdAt: now,
    });
  },
});

export const setTranscriptionEnabled = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { actorRole, session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    if (!isStaff(actorRole)) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.patch(session._id, {
      transcriptionEnabled: args.enabled,
      transcriptionStartedAt: args.enabled
        ? now
        : session.transcriptionStartedAt,
      transcriptionStoppedAt: !args.enabled
        ? now
        : session.transcriptionStoppedAt,
      updatedAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: args.enabled ? "transcription.start" : "transcription.stop",
      resourceType: "session",
      resourceId: String(session._id),
      createdAt: now,
    });
  },
});

export const listSegments = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    await assertCanAccessSession(ctx, args.actorClerkUserId, args.sessionId);
    return await ctx.db
      .query("transcriptSegments")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("asc")
      .take(2000);
  },
});

// Internal helper for server-side actions (handoff drafting, etc.).
export const listSegmentsInternal = query({
  args: {
    appointmentId: v.id("appointments"),
    internalJobKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected) return null;
    if (!args.internalJobKey || args.internalJobKey !== expected) return null;

    return await ctx.db
      .query("transcriptSegments")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .order("asc")
      .take(2000);
  },
});

export const upsertSegment = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    providerSegmentId: v.optional(v.string()),
    speakerLabel: v.string(),
    speakerRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("unknown"),
      ),
    ),
    text: v.string(),
    confidence: v.optional(v.number()),
    startMs: v.optional(v.number()),
    endMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { actorRole, session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    if (!isStaff(actorRole)) throw new ConvexError("Not authorized.");

    const now = Date.now();
    const text = args.text.trim().slice(0, 5000);
    if (!text) return;

    // Simple append-only by default. We can dedupe later with providerSegmentId if needed.
    await ctx.db.insert("transcriptSegments", {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      speakerLabel: args.speakerLabel.slice(0, 40),
      speakerRole: args.speakerRole,
      text,
      confidence:
        typeof args.confidence === "number"
          ? Math.max(0, Math.min(1, args.confidence))
          : undefined,
      startMs: args.startMs,
      endMs: args.endMs,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const editSegment = mutation({
  args: {
    actorClerkUserId: v.string(),
    segmentId: v.id("transcriptSegments"),
    editedText: v.string(),
  },
  handler: async (ctx, args) => {
    const seg = await ctx.db.get(args.segmentId);
    if (!seg) throw new ConvexError("Not found.");
    const { actorRole } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      seg.sessionId,
    );
    if (!isStaff(actorRole)) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.patch(seg._id, {
      editedText: args.editedText.trim().slice(0, 5000),
      updatedAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "transcript.segment_edited",
      resourceType: "transcriptSegment",
      resourceId: String(seg._id),
      createdAt: now,
    });
  },
});

export const addMarker = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    segmentId: v.optional(v.id("transcriptSegments")),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const { actorRole, session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    if (!isStaff(actorRole)) throw new ConvexError("Not authorized.");

    const now = Date.now();
    const note = args.note.trim().slice(0, 500);
    if (!note) throw new ConvexError("Note required.");

    const markerId = await ctx.db.insert("transcriptMarkers", {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      segmentId: args.segmentId,
      actorClerkUserId: args.actorClerkUserId,
      note,
      createdAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "transcript.marker_added",
      resourceType: "transcriptMarker",
      resourceId: String(markerId),
      createdAt: now,
    });
  },
});

export const searchSegmentsByPatient = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    q: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];

    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const canView =
      Boolean(therapist?.therapistId) ||
      actor.role === "supervisor" ||
      actor.role === "admin";
    if (!canView) return [];

    const q = args.q.trim().toLowerCase();
    if (!q) return [];

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_patient", (q2) => q2.eq("patientId", args.patientId))
      .order("desc")
      .take(25);

    const results: Array<{
      sessionId: Id<"sessions">;
      appointmentId: Id<"appointments">;
      speakerLabel: string;
      text: string;
      createdAt: number;
    }> = [];

    for (const s of sessions) {
      const segments = await ctx.db
        .query("transcriptSegments")
        .withIndex("by_appointment", (q2) =>
          q2.eq("appointmentId", s.appointmentId),
        )
        .order("desc")
        .take(300);

      for (const seg of segments) {
        const text = seg.editedText ?? seg.text;
        if (text.toLowerCase().includes(q)) {
          results.push({
            sessionId: seg.sessionId,
            appointmentId: seg.appointmentId,
            speakerLabel: seg.speakerLabel,
            text,
            createdAt: seg.createdAt,
          });
        }
        if (results.length >= 50) break;
      }
      if (results.length >= 50) break;
    }

    results.sort((a, b) => b.createdAt - a.createdAt);
    return results.slice(0, 50);
  },
});
