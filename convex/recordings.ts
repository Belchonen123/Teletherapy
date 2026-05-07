import { ConvexError, v } from "convex/values";

import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api, internal } from "./_generated/api";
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

function requireDailyKey() {
  const key = process.env.DAILY_CO_API_KEY ?? process.env.DAILY_API_KEY;
  if (!key) throw new ConvexError("Missing DAILY_CO_API_KEY.");
  return key;
}

async function dailyFetch(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const key = requireDailyKey();
  const resp = await fetch(`https://api.daily.co/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg =
      (json && (json.error ?? json.message)) ||
      `Daily API error (${resp.status})`;
    throw new ConvexError(msg);
  }
  return json;
}

function retentionDaysDefault() {
  const raw = process.env.RECORDING_RETENTION_DAYS_DEFAULT ?? "30";
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1 || n > 3650) return 30;
  return n;
}

async function writeAudit(
  ctx: MutationCtx,
  actorClerkUserId: string,
  actionName: string,
  resourceType: string,
  resourceId: string,
  metadata?: unknown,
) {
  await ctx.db.insert("auditEvents", {
    actorId: actorClerkUserId,
    action: actionName,
    resourceType,
    resourceId,
    metadata: metadata ? JSON.stringify(metadata).slice(0, 5000) : undefined,
    createdAt: Date.now(),
  });
}

export const recordRecordingConsent = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    agreed: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!args.agreed) throw new ConvexError("Consent required.");
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");

    const now = Date.now();

    if (actor.role === "patient") {
      const patientId = await resolvePatientIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (
        !patientId ||
        patientId !== session.patientId ||
        patientId !== appt.patientId
      )
        throw new ConvexError("Not authorized.");
      await ctx.db.patch(session._id, {
        patientRecordingConsentedAt: now,
        updatedAt: now,
      });
      await writeAudit(
        ctx,
        args.actorClerkUserId,
        "recording_consent.patient",
        "session",
        String(session._id),
      );
      return;
    }

    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (
      !therapist?.therapistId ||
      therapist.therapistId !== session.therapistId ||
      therapist.therapistId !== appt.therapistId
    ) {
      throw new ConvexError("Not authorized.");
    }

    await ctx.db.patch(session._id, {
      therapistRecordingConsentedAt: now,
      updatedAt: now,
    });
    await writeAudit(
      ctx,
      args.actorClerkUserId,
      "recording_consent.staff",
      "session",
      String(session._id),
      { role: therapist.role },
    );
  },
});

export const revokeRecordingConsent = mutation({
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
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const isPatient =
      actor.role === "patient" && patientId && patientId === session.patientId;
    const isStaffActor = Boolean(
      therapist?.therapistId && therapist.therapistId === session.therapistId,
    );
    if (!isPatient && !isStaffActor) throw new ConvexError("Not authorized.");

    const now = Date.now();
    await ctx.db.patch(session._id, {
      recordingRevokedAt: now,
      recordingActive: false,
      updatedAt: now,
    });
    await writeAudit(
      ctx,
      args.actorClerkUserId,
      "recording_consent.revoked",
      "session",
      String(session._id),
    );

    // If we already stored a file asset, delete it immediately.
    if (session.recordingFileId) {
      await ctx.runMutation(internal.recordings.deleteRecordingFileInternal, {
        actorClerkUserId: args.actorClerkUserId,
        sessionId: session._id,
        fileAssetId: session.recordingFileId,
      });
    }
  },
});

export const startRecording = action({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    // Only staff can start recording.
    const actor = await ctx.runQuery(api.video.sessionForToken, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
    });
    if (!actor || actor.actorRole !== "therapist")
      throw new ConvexError("Not authorized.");

    const raw = await ctx.runQuery(
      internal.recordings.getRecordingGateInternal,
      { sessionId: args.sessionId },
    );
    if (!raw) throw new ConvexError("Session not found.");
    if (!raw.dailyRoomName) throw new ConvexError("Room not ready.");
    if (!raw.patientJoinedAt || !raw.therapistJoinedAt)
      throw new ConvexError("Both parties must join before recording.");
    if (!raw.patientRecordingConsentedAt || !raw.therapistRecordingConsentedAt)
      throw new ConvexError("Dual consent required.");
    if (raw.recordingActive) return { ok: true };

    const started = (await dailyFetch(
      `/rooms/${encodeURIComponent(raw.dailyRoomName)}/recordings/start`,
      { method: "POST" },
    )) as {
      id?: unknown;
    };

    const dailyRecordingId = typeof started.id === "string" ? started.id : null;
    if (!dailyRecordingId) throw new ConvexError("Recording start failed.");

    await ctx.runMutation(internal.recordings.markRecordingStartedInternal, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
      dailyRecordingId,
      expiresAt: Date.now() + retentionDaysDefault() * 24 * 60 * 60 * 1000,
    });

    return { ok: true };
  },
});

export const stopRecording = action({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const raw = await ctx.runQuery(
      internal.recordings.getRecordingGateInternal,
      { sessionId: args.sessionId },
    );
    if (!raw) throw new ConvexError("Session not found.");
    if (!raw.dailyRoomName) throw new ConvexError("Room not ready.");
    if (!raw.dailyRecordingId) throw new ConvexError("Recording not started.");

    // Only staff can stop recording.
    const actor = await ctx.runQuery(api.video.sessionForToken, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
    });
    if (!actor || actor.actorRole !== "therapist")
      throw new ConvexError("Not authorized.");

    await dailyFetch(
      `/rooms/${encodeURIComponent(raw.dailyRoomName)}/recordings/stop`,
      { method: "POST" },
    );
    await ctx.runMutation(internal.recordings.markRecordingStoppedInternal, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
    });

    // Best-effort finalize to Convex storage.
    await ctx.runAction(api.recordings.finalizeRecordingToStorage, {
      sessionId: args.sessionId,
    });

    return { ok: true };
  },
});

export const listRecordingsForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const canView =
      (actor.role === "patient" && patientId === args.patientId) ||
      Boolean(therapist?.therapistId) ||
      actor.role === "supervisor" ||
      actor.role === "admin";
    if (!canView) return [];

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(50);

    const out: Array<{
      sessionId: Id<"sessions">;
      fileAssetId: Id<"fileAssets">;
      createdAt: number;
      expiresAt: number | null;
    }> = [];
    for (const s of sessions) {
      if (!s.recordingFileId) continue;
      out.push({
        sessionId: s._id,
        fileAssetId: s.recordingFileId,
        createdAt: s.recordingStartedAt ?? s.createdAt,
        expiresAt: s.recordingExpiresAt ?? null,
      });
    }
    return out;
  },
});

export const getRecordingDownloadUrl = query({
  args: { actorClerkUserId: v.string(), fileAssetId: v.id("fileAssets") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const asset = await ctx.db.get(args.fileAssetId);
    if (!asset || asset.fileKind !== "session_recording" || !asset.storageId)
      return null;

    // Owner is session; enforce access via session row.
    if (asset.ownerType !== "session") return null;
    const session = await ctx.db.get(asset.ownerId as Id<"sessions">);
    if (!session) return null;

    const patientId = await resolvePatientIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const therapist = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const canView =
      (actor.role === "patient" &&
        patientId &&
        patientId === session.patientId) ||
      Boolean(
        therapist?.therapistId && therapist.therapistId === session.therapistId,
      ) ||
      actor.role === "supervisor" ||
      actor.role === "admin";
    if (!canView) return null;

    return await ctx.storage.getUrl(asset.storageId);
  },
});

export const getRecordingDownloadUrlWithAudit = mutation({
  args: { actorClerkUserId: v.string(), fileAssetId: v.id("fileAssets") },
  handler: async (ctx, args): Promise<string | null> => {
    const url: string | null = await ctx.runQuery(
      api.recordings.getRecordingDownloadUrl,
      {
        actorClerkUserId: args.actorClerkUserId,
        fileAssetId: args.fileAssetId,
      },
    );
    if (!url) return null;
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "recording.access",
      resourceType: "fileAsset",
      resourceId: String(args.fileAssetId),
      createdAt: Date.now(),
    });
    return url;
  },
});

export const getRecordingGateInternal = internalQuery({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.sessionId);
  },
});

export const markRecordingStartedInternal = internalMutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    dailyRecordingId: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return;
    const now = Date.now();
    await ctx.db.patch(session._id, {
      dailyRecordingId: args.dailyRecordingId,
      recordingActive: true,
      recordingStartedAt: now,
      recordingExpiresAt: args.expiresAt,
      updatedAt: now,
    });
    await writeAudit(
      ctx,
      args.actorClerkUserId,
      "recording.start",
      "session",
      String(session._id),
      { dailyRecordingId: args.dailyRecordingId },
    );
  },
});

export const markRecordingStoppedInternal = internalMutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return;
    const now = Date.now();
    await ctx.db.patch(session._id, {
      recordingActive: false,
      recordingStoppedAt: now,
      updatedAt: now,
    });
    await writeAudit(
      ctx,
      args.actorClerkUserId,
      "recording.stop",
      "session",
      String(session._id),
    );
  },
});

export const deleteRecordingFileInternal = internalMutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    fileAssetId: v.id("fileAssets"),
  },
  handler: async (ctx, args) => {
    const asset = await ctx.db.get(args.fileAssetId);
    if (!asset) return;
    if (asset.storageId) {
      await ctx.storage.delete(asset.storageId);
    }
    await ctx.db.delete(asset._id);
    const session = await ctx.db.get(args.sessionId);
    if (session && session.recordingFileId === asset._id) {
      await ctx.db.patch(session._id, {
        recordingFileId: undefined,
        updatedAt: Date.now(),
      });
    }
    await writeAudit(
      ctx,
      args.actorClerkUserId,
      "recording.delete",
      "fileAsset",
      String(asset._id),
    );
  },
});

export const finalizeRecordingToStorage = action({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.runQuery(
      internal.recordings.getRecordingGateInternal,
      { sessionId: args.sessionId },
    );
    if (!session) return { ok: false };
    if (session.recordingRevokedAt) return { ok: false };
    if (!session.dailyRecordingId) return { ok: false };
    if (session.recordingFileId) return { ok: true };

    // Generate a short-lived access link for the recording MP4.
    const access = (await dailyFetch(
      `/recordings/${encodeURIComponent(session.dailyRecordingId)}/access-link`,
    )) as {
      download_link?: unknown;
      link?: unknown;
    };
    const download =
      (typeof access.download_link === "string"
        ? access.download_link
        : null) ?? (typeof access.link === "string" ? access.link : null);
    if (!download) return { ok: false };

    const resp = await fetch(download);
    if (!resp.ok) return { ok: false };
    const contentType = resp.headers.get("content-type") ?? "video/mp4";
    const arrayBuffer = await resp.arrayBuffer();

    const storageId = await ctx.storage.store(
      new Blob([arrayBuffer], { type: contentType }),
    );
    const fileAssetId = await ctx.runMutation(api.files.attachStoredFile, {
      storageId,
      ownerType: "session",
      ownerId: String(session._id),
      fileKind: "session_recording",
      displayName: `Session recording ${String(session._id)}.mp4`,
      contentType,
    });

    await ctx.runMutation(
      internal.recordings.attachRecordingToSessionInternal,
      {
        sessionId: session._id,
        fileAssetId,
      },
    );

    return { ok: true };
  },
});

export const attachRecordingToSessionInternal = internalMutation({
  args: { sessionId: v.id("sessions"), fileAssetId: v.id("fileAssets") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return;
    await ctx.db.patch(session._id, {
      recordingFileId: args.fileAssetId,
      updatedAt: Date.now(),
    });
  },
});

export const cleanupExpiredRecordings = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const sessions = await ctx.db.query("sessions").order("desc").take(2000);
    for (const s of sessions) {
      if (!s.recordingFileId || !s.recordingExpiresAt) continue;
      if (s.recordingRevokedAt) continue;
      if (s.recordingExpiresAt > now) continue;

      // Soft-revoke and delete immediately
      await ctx.db.patch(s._id, { recordingRevokedAt: now, updatedAt: now });

      const asset = await ctx.db.get(s.recordingFileId);
      if (asset?.storageId) {
        await ctx.storage.delete(asset.storageId);
      }
      if (asset) {
        await ctx.db.delete(asset._id);
      }
      await ctx.db.patch(s._id, { recordingFileId: undefined, updatedAt: now });

      await ctx.db.insert("auditEvents", {
        actorId: "system",
        action: "recording.retention_delete",
        resourceType: "session",
        resourceId: String(s._id),
        metadata: JSON.stringify({ expiresAt: s.recordingExpiresAt }).slice(
          0,
          5000,
        ),
        createdAt: now,
      });
    }
  },
});
