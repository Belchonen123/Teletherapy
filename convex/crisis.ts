import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  closeAgentEscalation,
  createAgentEscalation,
} from "./agentEscalationHelpers";

import { classifyCrisisSignals } from "./crisisClassifier";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type StaffRole = "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole): role is StaffRole {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function toBasicAuth(user: string, pass: string) {
  const raw = `${user}:${pass}`;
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
    return { role: appUser.role as StaffRole, therapistId: byClerk._id };

  if (appUser.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail)
      return { role: appUser.role as StaffRole, therapistId: byEmail._id };
  }
  return { role: appUser.role as StaffRole, therapistId: null };
}

async function supervisorEmails(ctx: QueryCtx) {
  const admins = await ctx.db
    .query("appUsers")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .collect();
  const supervisors = await ctx.db
    .query("appUsers")
    .withIndex("by_role", (q) => q.eq("role", "supervisor"))
    .collect();
  const emails = [...admins, ...supervisors]
    .map((u) => u.email)
    .filter((e): e is string => Boolean(e));
  return Array.from(new Set(emails)).slice(0, 25);
}

async function supervisorPhones(ctx: QueryCtx) {
  const admins = await ctx.db
    .query("appUsers")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .collect();
  const supervisors = await ctx.db
    .query("appUsers")
    .withIndex("by_role", (q) => q.eq("role", "supervisor"))
    .collect();
  const clerkIds = [...admins, ...supervisors].map((u) => u.clerkUserId);

  const phones: string[] = [];
  for (const clerkUserId of clerkIds) {
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
      .unique();
    if (settings?.phone) phones.push(settings.phone);
  }
  return Array.from(new Set(phones)).slice(0, 25);
}

async function closeCrisisEscalationForEvent(
  ctx: MutationCtx,
  args: {
    crisisEventId: Id<"crisisEvents">;
    actorClerkUserId: string;
    resolutionNote: string;
    closedAt: number;
  },
) {
  const alerts = await ctx.db
    .query("staffAlerts")
    .withIndex("by_kind", (q) => q.eq("kind", "crisis"))
    .collect();
  const alert = alerts.find((row) => row.crisisEventId === args.crisisEventId);
  await closeAgentEscalation(ctx, {
    escalationId: alert?.escalationId,
    actorClerkUserId: args.actorClerkUserId,
    resolutionNote: args.resolutionNote,
    closedAt: args.closedAt,
  });
  if (alert) {
    await ctx.db.patch(alert._id, {
      ackAt: alert.ackAt ?? args.closedAt,
      ackByClerkUserId: alert.ackByClerkUserId ?? args.actorClerkUserId,
    });
  }
}

export const startMonitoringIfNeeded = mutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    // Only the assigned therapist (or supervisor/admin) can start monitoring.
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (
        !resolved?.therapistId ||
        resolved.therapistId !== session.therapistId
      )
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    if (session.crisisMonitorStartedAt) return;

    await ctx.db.patch(session._id, {
      crisisMonitorStartedAt: now,
      lastCrisisScanAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(30_000, api.crisis.monitorTick, {
      sessionId: session._id,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "crisis_monitor.started",
      resourceType: "session",
      resourceId: String(session._id),
      createdAt: now,
    });
  },
});

export const monitorTick = action({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const internalJobKey = process.env.CONVEX_INTERNAL_JOB_KEY;
    const session = await ctx.runQuery(
      api.video.getSessionStatusBySessionIdInternal,
      { sessionId: args.sessionId, internalJobKey },
    );
    if (!session) return;

    // Stop monitoring after end.
    if (
      session.endedAt ||
      session.status === "completed" ||
      session.status === "locked"
    )
      return;

    const now = Date.now();
    const since = session.lastCrisisScanAt ?? session.startedAt ?? now - 30_000;

    const segs = await ctx.runQuery(api.crisis._recentTranscriptSegments, {
      appointmentId: session.appointmentId,
      since,
    });
    const msgs = await ctx.runQuery(api.crisis._recentSessionMessages, {
      sessionId: session._id,
      since,
    });

    const inputs: { source: "transcript" | "chat"; text: string }[] = [];
    for (const s of segs) inputs.push({ source: "transcript", text: s.text });
    for (const m of msgs) inputs.push({ source: "chat", text: m.body });

    const signal = classifyCrisisSignals(inputs);

    // Always advance scan time and reschedule.
    await ctx.runMutation(api.crisis._setLastScanAt, {
      sessionId: session._id,
      ts: now,
    });
    await ctx.scheduler.runAfter(30_000, api.crisis.monitorTick, {
      sessionId: session._id,
    });

    if (!signal) return;

    // Avoid spamming multiple events back-to-back.
    const existing = await ctx.runQuery(api.crisis._openEventForSession, {
      sessionId: session._id,
    });
    if (existing) return;

    const eventId = await ctx.runMutation(api.crisis._createEvent, {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      patientId: session.patientId,
      therapistId: session.therapistId,
      category: signal.category,
      confidence: signal.confidence,
      matchedTerms: signal.matchedTerms,
      snippet: signal.snippet,
      detectedAt: now,
    });

    await ctx.runMutation(api.crisis._createStaffAlert, {
      crisisEventId: eventId,
      sessionId: session._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      createdAt: now,
    });

    await ctx.runMutation(api.crisis._auditDetected, {
      crisisEventId: eventId,
      sessionId: session._id,
      category: signal.category,
      confidence: signal.confidence,
      matchedTerms: signal.matchedTerms,
      detectedAt: now,
    });

    // Supervisor/admin notifications.
    await ctx.runAction(api.crisis._notifySupervisors, {
      crisisEventId: eventId,
      sessionId: session._id,
      category: signal.category,
      snippet: signal.snippet,
    });
  },
});

export const _recentTranscriptSegments = query({
  args: { appointmentId: v.id("appointments"), since: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("transcriptSegments")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .order("desc")
      .take(120);
    return rows
      .filter((r) => r.createdAt > args.since)
      .map((r) => ({ text: r.editedText ?? r.text, createdAt: r.createdAt }));
  },
});

export const _recentSessionMessages = query({
  args: { sessionId: v.id("sessions"), since: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("sessionMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(120);
    return rows
      .filter((r) => r.createdAt > args.since)
      .map((r) => ({ body: r.body, createdAt: r.createdAt }));
  },
});

export const _setLastScanAt = mutation({
  args: { sessionId: v.id("sessions"), ts: v.number() },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return;
    await ctx.db.patch(session._id, {
      lastCrisisScanAt: args.ts,
      updatedAt: args.ts,
    });
  },
});

export const _openEventForSession = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session?.activeCrisisEventId) return null;
    const ev = await ctx.db.get(session.activeCrisisEventId);
    if (!ev || ev.status !== "open") return null;
    return ev;
  },
});

export const _createEvent = mutation({
  args: {
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    category: v.union(
      v.literal("suicide"),
      v.literal("homicide"),
      v.literal("abuse"),
    ),
    confidence: v.number(),
    matchedTerms: v.array(v.string()),
    snippet: v.string(),
    detectedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("crisisEvents", {
      sessionId: args.sessionId,
      appointmentId: args.appointmentId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      category: args.category,
      confidence: Math.max(0, Math.min(1, args.confidence)),
      matchedTerms: args.matchedTerms.slice(0, 20),
      snippet: args.snippet.slice(0, 1000),
      status: "open",
      detectedAt: args.detectedAt,
      createdAt: args.detectedAt,
      updatedAt: args.detectedAt,
    });

    const session = await ctx.db.get(args.sessionId);
    if (session) {
      await ctx.db.patch(session._id, {
        activeCrisisEventId: id,
        updatedAt: args.detectedAt,
      });
    }

    return id;
  },
});

export const _createStaffAlert = mutation({
  args: {
    crisisEventId: v.id("crisisEvents"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    createdAt: v.number(),
  },
  handler: async (ctx, args) => {
    const alertId = await ctx.db.insert("staffAlerts", {
      kind: "crisis",
      crisisEventId: args.crisisEventId,
      sessionId: args.sessionId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      createdAt: args.createdAt,
    });
    const escalationId = await createAgentEscalation(ctx, {
      workerSlug: "scribe",
      workflowKey: "session.crisis_detected",
      entityType: "session",
      entityId: String(args.sessionId),
      riskClass: "clinical",
      urgency: "urgent",
      summary: "Mid-session crisis flag requires supervisor review",
      evidenceJson: JSON.stringify({
        staffAlertId: String(alertId),
        crisisEventId: String(args.crisisEventId),
        sessionId: String(args.sessionId),
        patientId: String(args.patientId),
        therapistId: String(args.therapistId),
      }),
      recommendedAction:
        "Open the session crisis event, confirm immediate safety steps, and document the outcome.",
      assignedRole: "supervisor",
      dueAt: args.createdAt + 15 * 60 * 1000,
      sourceAlertRef: `staffAlerts:${String(alertId)}`,
      createdAt: args.createdAt,
    });
    await ctx.db.patch(alertId, { escalationId });
  },
});

export const _auditDetected = mutation({
  args: {
    crisisEventId: v.id("crisisEvents"),
    sessionId: v.id("sessions"),
    category: v.union(
      v.literal("suicide"),
      v.literal("homicide"),
      v.literal("abuse"),
    ),
    confidence: v.number(),
    matchedTerms: v.array(v.string()),
    detectedAt: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: "crisis.detected",
      resourceType: "crisisEvent",
      resourceId: String(args.crisisEventId),
      metadata: JSON.stringify({
        sessionId: String(args.sessionId),
        category: args.category,
        confidence: args.confidence,
        matchedTerms: args.matchedTerms.slice(0, 20),
        detectedAt: args.detectedAt,
      }).slice(0, 5000),
      createdAt: args.detectedAt,
    });
  },
});

export const _notifySupervisors = action({
  args: {
    crisisEventId: v.id("crisisEvents"),
    sessionId: v.id("sessions"),
    category: v.union(
      v.literal("suicide"),
      v.literal("homicide"),
      v.literal("abuse"),
    ),
    snippet: v.string(),
  },
  handler: async (ctx, args) => {
    const emails = await ctx.runQuery(api.crisis._supervisorEmails, {});
    const phones = await ctx.runQuery(api.crisis._supervisorPhones, {});

    // Email alert
    if (emails.length && process.env.RESEND_API_KEY) {
      const { Resend } = await import("resend");
      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from:
          process.env.CLINICAL_ALERT_FROM_EMAIL ??
          "Teletherapy <onboarding@resend.dev>",
        to: emails,
        subject: `Crisis escalation detected (${args.category})`,
        text:
          `A crisis escalation signal was detected during a live session.\n\n` +
          `Category: ${args.category}\n` +
          `Session: ${String(args.sessionId)}\n` +
          `Event: ${String(args.crisisEventId)}\n\n` +
          `Snippet (PHI): ${args.snippet}\n\n` +
          `Follow your practice crisis policy and document actions in-app.`,
      });
    }

    // SMS alert (best-effort)
    if (phones.length) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const tokenAuth = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (sid && tokenAuth && (from || messagingServiceSid)) {
        const body = `Crisis alert (${args.category}). Session ${String(args.sessionId)}. Check staff dashboard now.`;
        for (const to of phones) {
          try {
            const basic = toBasicAuth(sid, tokenAuth);
            const params = new URLSearchParams();
            params.set("To", to);
            params.set("Body", body);
            if (messagingServiceSid) {
              params.set("MessagingServiceSid", messagingServiceSid);
            } else if (from) {
              params.set("From", from);
            }
            const resp = await fetch(
              `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
              {
                method: "POST",
                headers: {
                  Authorization: `Basic ${basic}`,
                  "Content-Type": "application/x-www-form-urlencoded",
                },
                body: params.toString(),
              },
            );
            if (!resp.ok)
              throw new Error(`Twilio SMS failed with ${resp.status}`);
          } catch {
            // Avoid PHI in logs.
          }
        }
      }
    }
  },
});

export const _supervisorEmails = query({
  args: {},
  handler: async (ctx) => {
    return await supervisorEmails(ctx);
  },
});

export const _supervisorPhones = query({
  args: {},
  handler: async (ctx) => {
    return await supervisorPhones(ctx);
  },
});

export const activeForSession = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;

    // Patient can know "a safety check is active" but not see details.
    if (actor.role === "patient") {
      const isThisPatient = await ctx.db
        .query("patients")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.actorClerkUserId),
        )
        .unique();
      if (!isThisPatient || isThisPatient._id !== session.patientId)
        return null;
      return session.activeCrisisEventId ? { status: "active" as const } : null;
    }

    if (!isStaff(actor.role as AppRole)) return null;
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (
        !resolved?.therapistId ||
        resolved.therapistId !== session.therapistId
      )
        return null;
    }

    if (!session.activeCrisisEventId) return null;
    const ev = await ctx.db.get(session.activeCrisisEventId);
    if (!ev || ev.status !== "open") return null;

    return {
      status: ev.status,
      crisisEventId: ev._id,
      category: ev.category,
      confidence: ev.confidence,
      snippet: ev.snippet,
      detectedAt: ev.detectedAt,
      matchedTerms: ev.matchedTerms,
    };
  },
});

export const dismissEvent = mutation({
  args: {
    actorClerkUserId: v.string(),
    crisisEventId: v.id("crisisEvents"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const ev = await ctx.db.get(args.crisisEventId);
    if (!ev) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== ev.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    await ctx.db.patch(ev._id, {
      status: "dismissed",
      dismissedAt: now,
      dismissedByClerkUserId: args.actorClerkUserId,
      dismissedReason: args.reason.trim().slice(0, 500),
      updatedAt: now,
    });

    const session = await ctx.db.get(ev.sessionId);
    if (session?.activeCrisisEventId === ev._id) {
      await ctx.db.patch(session._id, {
        activeCrisisEventId: undefined,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "crisis.dismissed",
      resourceType: "crisisEvent",
      resourceId: String(ev._id),
      metadata: JSON.stringify({
        reason: args.reason.trim().slice(0, 500),
      }).slice(0, 5000),
      createdAt: now,
    });

    await closeCrisisEscalationForEvent(ctx, {
      crisisEventId: ev._id,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: `Crisis event dismissed: ${args.reason.trim().slice(0, 500)}`,
      closedAt: now,
    });
  },
});

export const resolveEvent = mutation({
  args: {
    actorClerkUserId: v.string(),
    crisisEventId: v.id("crisisEvents"),
    outcome: v.union(
      v.literal("resolved_in_session"),
      v.literal("hospitalized"),
      v.literal("er_referred"),
      v.literal("welfare_check"),
      v.literal("follow_up_scheduled"),
      v.literal("unknown"),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const ev = await ctx.db.get(args.crisisEventId);
    if (!ev) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== ev.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    await ctx.db.patch(ev._id, {
      status: "resolved",
      resolvedAt: now,
      resolutionOutcome: args.outcome,
      resolutionNote: args.note?.trim().slice(0, 2000),
      updatedAt: now,
    });

    const session = await ctx.db.get(ev.sessionId);
    if (session?.activeCrisisEventId === ev._id) {
      await ctx.db.patch(session._id, {
        activeCrisisEventId: undefined,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "crisis.resolved",
      resourceType: "crisisEvent",
      resourceId: String(ev._id),
      metadata: JSON.stringify({ outcome: args.outcome }).slice(0, 5000),
      createdAt: now,
    });

    await closeCrisisEscalationForEvent(ctx, {
      crisisEventId: ev._id,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: `Crisis event resolved: ${args.outcome}`,
      closedAt: now,
    });
  },
});

export const addAction = mutation({
  args: {
    actorClerkUserId: v.string(),
    crisisEventId: v.id("crisisEvents"),
    actionType: v.union(
      v.literal("called_988"),
      v.literal("called_911"),
      v.literal("safety_plan_completed"),
      v.literal("sent_to_er"),
      v.literal("welfare_check_requested"),
      v.literal("mandatory_report_filed"),
      v.literal("contacted_supervisor"),
      v.literal("other"),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const ev = await ctx.db.get(args.crisisEventId);
    if (!ev) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== ev.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    const id = await ctx.db.insert("crisisEventActions", {
      crisisEventId: ev._id,
      sessionId: ev.sessionId,
      patientId: ev.patientId,
      therapistId: ev.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      actionType: args.actionType,
      note: args.note?.trim().slice(0, 2000),
      createdAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "crisis.action_logged",
      resourceType: "crisisEvent",
      resourceId: String(ev._id),
      metadata: JSON.stringify({
        actionType: args.actionType,
        actionId: String(id),
      }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const listOpenAlerts = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (actor.role !== "admin" && actor.role !== "supervisor") return [];

    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    const alerts = await ctx.db
      .query("staffAlerts")
      .withIndex("by_created_at", (q) => q)
      .order("desc")
      .take(200);
    const crisisAlerts = alerts
      .filter((a) => a.kind === "crisis")
      .slice(0, limit);

    const out: Array<{
      alertId: Id<"staffAlerts">;
      createdAt: number;
      crisisEventId: Id<"crisisEvents">;
      appointmentId: Id<"appointments">;
      category: string;
      status: string;
      detectedAt: number;
      snippet: string;
      therapistId: Id<"therapists">;
      patientId: Id<"patients">;
      sessionId: Id<"sessions">;
    }> = [];

    for (const a of crisisAlerts) {
      const ev = await ctx.db.get(a.crisisEventId);
      if (!ev) continue;
      out.push({
        alertId: a._id,
        createdAt: a.createdAt,
        crisisEventId: ev._id,
        appointmentId: ev.appointmentId,
        category: ev.category,
        status: ev.status,
        detectedAt: ev.detectedAt,
        snippet: ev.snippet,
        therapistId: ev.therapistId,
        patientId: ev.patientId,
        sessionId: ev.sessionId,
      });
    }

    out.sort((a, b) => b.detectedAt - a.detectedAt);
    return out.slice(0, limit);
  },
});
