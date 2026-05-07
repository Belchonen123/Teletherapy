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

function suggestCpt(args: { visitType: string; minutes: number }) {
  const m = Math.max(0, Math.floor(args.minutes));
  if (args.visitType === "initial") return { code: "90791", minutes: m };
  // Common psychotherapy time bands (approximate).
  if (m >= 53) return { code: "90837", minutes: m };
  if (m >= 38) return { code: "90834", minutes: m };
  if (m >= 16) return { code: "90832", minutes: m };
  return { code: "90832", minutes: m };
}

function safeText(value: string | undefined, max: number) {
  const t = (value ?? "").trim();
  if (!t) return undefined;
  return t.slice(0, max);
}

async function assertCanAccessSession(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  sessionId: Id<"sessions">,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

  const session = await ctx.db.get(sessionId);
  if (!session) throw new ConvexError("Session not found.");
  const appt = await ctx.db.get(session.appointmentId);
  if (!appt) throw new ConvexError("Appointment not found.");

  if (actor.role === "therapist") {
    const resolved = await resolveTherapistIdForActor(ctx, actorClerkUserId);
    if (!resolved?.therapistId || resolved.therapistId !== session.therapistId)
      throw new ConvexError("Not authorized.");
  }

  return { actorRole: actor.role as AppRole, session, appt };
}

export const getForAppointment = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;

    const session = await ctx.db
      .query("sessions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .unique();
    if (!session) return null;

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    const handoff = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();

    const startedAt = session.startedAt ?? appt.startsAt;
    const endedAt = session.endedAt ?? appt.endsAt;
    const minutes = Math.max(0, Math.round((endedAt - startedAt) / 60000));
    const suggested = suggestCpt({ visitType: appt.visitType, minutes });

    return {
      sessionId: session._id,
      appointmentId: appt._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      sessionStartedAt: session.startedAt ?? null,
      sessionEndedAt: session.endedAt ?? null,
      scheduledStartsAt: appt.startsAt,
      scheduledEndsAt: appt.endsAt,
      visitType: appt.visitType,
      durationMinutes: minutes,
      suggestedBilling: suggested,
      handoff: handoff
        ? {
            handoffId: handoff._id,
            status: handoff.status,
            noteDrafted: handoff.noteDrafted,
            billingCaptured: handoff.billingCaptured,
            nextVisitScheduled: handoff.nextVisitScheduled,
            homeworkAssigned: handoff.homeworkAssigned,
            recapSent: handoff.recapSent,
            noteDraft: handoff.noteDraft ?? "",
            homework: handoff.homework ?? "",
            billingCptCode: handoff.billingCptCode ?? "",
            billingUnitsOrMinutes: handoff.billingUnitsOrMinutes ?? null,
            recapDraft: handoff.recapDraft ?? "",
            recapFinal: handoff.recapFinal ?? "",
            cadence: handoff.cadence ?? null,
            proposedRecurringId: handoff.proposedRecurringId ?? null,
            startedAt: handoff.startedAt,
            completedAt: handoff.completedAt ?? null,
          }
        : null,
    };
  },
});

export const start = mutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const { session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );

    const existing = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();
    if (existing) return existing._id;

    const now = Date.now();
    const id = await ctx.db.insert("sessionHandoffs", {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      patientId: session.patientId,
      therapistId: session.therapistId,
      status: "in_progress",
      noteDrafted: false,
      billingCaptured: false,
      nextVisitScheduled: false,
      homeworkAssigned: false,
      recapSent: false,
      startedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "handoff.started",
      resourceType: "session",
      resourceId: String(session._id),
      createdAt: now,
    });

    return id;
  },
});

export const save = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    noteDraft: v.optional(v.string()),
    billingCptCode: v.optional(v.string()),
    billingUnitsOrMinutes: v.optional(v.number()),
    homework: v.optional(v.string()),
    cadence: v.optional(v.union(v.literal("weekly"), v.literal("biweekly"))),
    proposedRecurringId: v.optional(v.string()),
    recapDraft: v.optional(v.string()),
    recapFinal: v.optional(v.string()),
    flags: v.object({
      noteDrafted: v.boolean(),
      billingCaptured: v.boolean(),
      nextVisitScheduled: v.boolean(),
      homeworkAssigned: v.boolean(),
      recapSent: v.boolean(),
    }),
    markComplete: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { session, appt } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );

    const row =
      (await ctx.db
        .query("sessionHandoffs")
        .withIndex("by_session", (q) => q.eq("sessionId", session._id))
        .unique()) ?? null;
    if (!row) throw new ConvexError("Handoff not started.");

    const now = Date.now();

    const mustComplete = args.flags.noteDrafted && args.flags.billingCaptured;
    if (args.markComplete && !mustComplete) {
      throw new ConvexError("Must complete notes + billing before finishing.");
    }

    // One atomic update keeps chart state consistent: either all changes apply or none.
    await ctx.db.patch(row._id, {
      noteDrafted: args.flags.noteDrafted,
      billingCaptured: args.flags.billingCaptured,
      nextVisitScheduled: args.flags.nextVisitScheduled,
      homeworkAssigned: args.flags.homeworkAssigned,
      recapSent: args.flags.recapSent,

      noteDraft: safeText(args.noteDraft, 25_000),
      billingCptCode: safeText(args.billingCptCode, 20),
      billingUnitsOrMinutes:
        typeof args.billingUnitsOrMinutes === "number"
          ? Math.max(0, Math.floor(args.billingUnitsOrMinutes))
          : undefined,
      homework: safeText(args.homework, 5000),
      cadence: args.cadence,
      proposedRecurringId: args.proposedRecurringId,
      recapDraft: safeText(args.recapDraft, 4000),
      recapFinal: safeText(args.recapFinal, 4000),

      status: args.markComplete ? "completed" : row.status,
      completedAt: args.markComplete
        ? (row.completedAt ?? now)
        : row.completedAt,
      updatedAt: now,
    });

    if (args.markComplete) {
      // Create a note queue item so unfinished documentation is visible elsewhere.
      // (Even if note text is in the handoff, this ensures workflow continuity.)
      const dueAt = now + 24 * 60 * 60 * 1000;
      await ctx.db.insert("clinicalNotes", {
        patientId: session.patientId,
        therapistId: session.therapistId,
        appointmentId: session.appointmentId,
        status: "draft",
        dueAt,
        sessionDate: session.endedAt ?? appt.endsAt,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.insert("auditEvents", {
        actorId: args.actorClerkUserId,
        action: "handoff.completed",
        resourceType: "session",
        resourceId: String(session._id),
        metadata: JSON.stringify({
          durationMinutes:
            Math.round(((now - (session.endedAt ?? now)) / 60000) * 10) / 10,
        }),
        createdAt: now,
      });
    }
  },
});

export const cleanupFlagsForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;

    // Staff: keep it lightweight and focused.
    const alertsForPatient = await ctx.db
      .query("clinicalAlerts")
      .withIndex("by_status", (q) => q.eq("status", "open"))
      .filter((q) => q.eq(q.field("patientId"), args.patientId))
      .take(25);

    const overdueNotes = await ctx.db
      .query("clinicalNotes")
      .filter((q) => q.eq(q.field("patientId"), args.patientId))
      .filter((q) => q.neq(q.field("status"), "signed"))
      .filter((q) => q.lt(q.field("dueAt"), Date.now()))
      .take(25);

    return {
      openClinicalAlerts: alertsForPatient.length,
      overdueNotes: overdueNotes.length,
    };
  },
});

export const generateRecapDraft = action({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    // Staff-only.
    const role = await ctx.runQuery(api.auth.currentRole, {
      clerkUserId: args.actorClerkUserId,
    });
    if (
      !role ||
      (role !== "therapist" && role !== "supervisor" && role !== "admin")
    ) {
      throw new ConvexError("Not authorized.");
    }

    const session = await ctx.runQuery(
      api.video.getSessionStatusBySessionIdInternal,
      {
        sessionId: args.sessionId,
        internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
      },
    );
    if (!session) throw new ConvexError("Session not found.");

    const segments = await ctx.runQuery(api.transcripts.listSegmentsInternal, {
      appointmentId: session.appointmentId,
      internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
    });
    const raw = (segments ?? [])
      .map((s: { editedText?: string | undefined; text: string }) =>
        (s.editedText ?? s.text).trim(),
      )
      .filter(Boolean)
      .slice(-80);
    const transcript = raw.join("\n").slice(0, 12_000);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new ConvexError("Missing ANTHROPIC_API_KEY.");
    const model =
      process.env.ANTHROPIC_HANDOFF_MODEL ?? "claude-3-5-sonnet-latest";

    const prompt =
      "You are drafting a brief, warm post-session recap message from a therapist to a patient.\n" +
      "Rules:\n" +
      "- Keep it under 900 characters.\n" +
      "- Do not include diagnoses unless explicitly stated by the therapist in-session.\n" +
      "- Use supportive tone. No jargon.\n" +
      "- Include up to 3 bullet points: (1) what we worked on, (2) one coping tool to practice, (3) optional homework.\n" +
      "- If crisis content appears, do NOT summarize details; instead provide a general support message and encourage contacting 988/911 if needed.\n\n" +
      "Transcript excerpt:\n" +
      transcript;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        temperature: 0.4,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!resp.ok) throw new ConvexError("AI recap draft failed.");
    type AnthropicText = { type: "text"; text: string };
    type AnthropicResp = { content?: AnthropicText[] };
    const body = (await resp.json()) as AnthropicResp;
    const text =
      body.content
        ?.map((p) => p.text)
        .join("\n")
        .trim() ?? "";
    return { draft: text.slice(0, 4000) };
  },
});

// AI draft for structured notes is implemented in convex/structuredNotes.ts.

export const markRecapSent = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    recapFinal: v.string(),
  },
  handler: async (ctx, args) => {
    const { session } = await assertCanAccessSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    const row = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();
    if (!row) throw new ConvexError("Handoff not started.");

    const now = Date.now();
    await ctx.db.patch(row._id, {
      recapFinal: safeText(args.recapFinal, 4000),
      recapSent: true,
      updatedAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "handoff.recap_sent",
      resourceType: "session",
      resourceId: String(session._id),
      createdAt: now,
    });
  },
});

export const sendRecapToPatient = action({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    recapFinal: v.string(),
  },
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(api.auth.currentRole, {
      clerkUserId: args.actorClerkUserId,
    });
    if (
      !role ||
      (role !== "therapist" && role !== "supervisor" && role !== "admin")
    )
      throw new ConvexError("Not authorized.");

    const recap = args.recapFinal.trim().slice(0, 4000);
    if (!recap) throw new ConvexError("Recap required.");

    const session = await ctx.runQuery(
      api.video.getSessionStatusBySessionIdInternal,
      {
        sessionId: args.sessionId,
        internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
      },
    );
    if (!session) throw new ConvexError("Session not found.");

    const patient = await ctx.runQuery(api.handoff._patientContactInternal, {
      patientId: session.patientId,
      internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
    });
    if (!patient) throw new ConvexError("Patient not found.");

    // Email
    if (process.env.RESEND_API_KEY && patient.email) {
      const { Resend } = await import("resend");
      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from:
          process.env.PATIENT_RECAP_FROM_EMAIL ??
          "Teletherapy <onboarding@resend.dev>",
        to: patient.email,
        subject: "Your session recap",
        text: recap,
      });
    }

    // SMS (best-effort)
    if (patient.phone) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const tokenAuth = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (sid && tokenAuth && (from || messagingServiceSid)) {
        const basic = toBasicAuth(sid, tokenAuth);
        const params = new URLSearchParams();
        params.set("To", patient.phone);
        params.set("Body", recap.slice(0, 1400));
        if (messagingServiceSid)
          params.set("MessagingServiceSid", messagingServiceSid);
        else if (from) params.set("From", from);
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
        if (!resp.ok) throw new ConvexError("SMS send failed.");
      }
    }

    await ctx.runMutation(api.handoff.markRecapSent, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
      recapFinal: recap,
    });
    return { ok: true };
  },
});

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

export const _patientContactInternal = query({
  args: { patientId: v.id("patients"), internalJobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected) return null;
    if (!args.internalJobKey || args.internalJobKey !== expected) return null;

    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;
    const clerkUserId = patient.clerkUserId;
    const settings = clerkUserId
      ? await ctx.db
          .query("userSettings")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", clerkUserId),
          )
          .unique()
      : null;
    return { email: patient.email ?? null, phone: settings?.phone ?? null };
  },
});
