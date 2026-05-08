import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

type StaffRole = "therapist" | "supervisor" | "admin";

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
  const role = appUser.role as StaffRole | string;
  if (role !== "therapist" && role !== "supervisor" && role !== "admin")
    return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role: role as StaffRole, therapistId: byClerk._id };
  if (appUser.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail) return { role: role as StaffRole, therapistId: byEmail._id };
  }
  return { role: role as StaffRole, therapistId: null };
}

function feedbackLink(token: string) {
  const base =
    process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
  return base ? `${base}/feedback/${token}` : "";
}

export const sendSessionFeedbackRequest = action({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.runQuery(api.video.getSessionInternal, {
      sessionId: args.sessionId,
    });
    if (!session) return;

    const sessionRow = await ctx.runQuery(api.feedback.getRequestContext, {
      sessionId: args.sessionId,
    });
    if (!sessionRow) return;
    if (!sessionRow.patient.clerkUserId) return;

    const existing = await ctx.runQuery(api.feedback.getRequestBySession, {
      sessionId: args.sessionId,
    });
    const token = existing?.token ?? crypto.randomUUID();

    const link = feedbackLink(token);
    if (!link) return;

    let requestId: Id<"sessionFeedbackRequests">;

    if (existing) {
      requestId = existing._id;
    } else {
      requestId = await ctx.runMutation(api.feedback.createRequest, {
        sessionId: args.sessionId,
        appointmentId: sessionRow.appointmentId,
        patientId: sessionRow.patientId,
        therapistId: sessionRow.therapistId,
        token,
      });
    }

    const message = `Thanks for meeting with your therapist today. Could you share quick feedback? It takes under 30 seconds: ${link}`;

    let emailStatus: "sent" | "skipped" | "failed" = "skipped";
    let smsStatus: "sent" | "skipped" | "failed" = "skipped";
    let lastError: string | undefined;

    // Email
    if (process.env.RESEND_API_KEY && sessionRow.patient.email) {
      try {
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        await resend.emails.send({
          from:
            process.env.DEMO_REQUEST_FROM_EMAIL ??
            "Teletherapy <onboarding@resend.dev>",
          to: sessionRow.patient.email,
          subject: "How was your session?",
          text: message,
        });
        emailStatus = "sent";
      } catch (err) {
        emailStatus = "failed";
        lastError = err instanceof Error ? err.message : "Email failed";
      }
    }

    // SMS
    if (sessionRow.patient.phone) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const tokenAuth = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (sid && tokenAuth && (from || messagingServiceSid)) {
        try {
          const basic = toBasicAuth(sid, tokenAuth);
          const params = new URLSearchParams();
          params.set("To", sessionRow.patient.phone);
          params.set("Body", message);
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
          if (!resp.ok)
            throw new Error(`Twilio SMS failed with ${resp.status}`);
          smsStatus = "sent";
        } catch (err) {
          smsStatus = "failed";
          lastError = err instanceof Error ? err.message : "SMS failed";
        }
      }
    }

    await ctx.runMutation(api.feedback.markRequestSent, {
      requestId,
      emailStatus,
      smsStatus,
      error: lastError,
    });

    await ctx.runMutation(api.feedback.auditRequest, {
      sessionId: args.sessionId,
      action: "feedback.request_sent",
      metadata: JSON.stringify({
        requestId: String(requestId),
        emailStatus,
        smsStatus,
      }),
    });
  },
});

export const getRequestContext = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) return null;
    const patient = await ctx.db.get(appt.patientId);
    const therapist = await ctx.db.get(appt.therapistId);
    if (!patient || !therapist) return null;

    const settings = patient.clerkUserId
      ? await ctx.db
          .query("userSettings")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", patient.clerkUserId ?? ""),
          )
          .unique()
      : null;

    const appUser = patient.clerkUserId
      ? await ctx.db
          .query("appUsers")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", patient.clerkUserId ?? ""),
          )
          .unique()
      : null;

    return {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      patient: {
        clerkUserId: patient.clerkUserId ?? null,
        email: appUser?.email ?? null,
        phone: settings?.phone ?? null,
      },
    };
  },
});

export const getRequestBySession = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("sessionFeedbackRequests")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(1);
    return rows[0] ?? null;
  },
});

export const createRequest = mutation({
  args: {
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const id = await ctx.db.insert("sessionFeedbackRequests", {
      ...args,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  },
});

export const markRequestSent = mutation({
  args: {
    requestId: v.id("sessionFeedbackRequests"),
    emailStatus: v.union(
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    smsStatus: v.union(
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const patch: Record<string, unknown> = {
      emailStatus: args.emailStatus,
      smsStatus: args.smsStatus,
      updatedAt: now,
    };
    if (args.emailStatus === "sent") patch.sentEmailAt = now;
    if (args.smsStatus === "sent") patch.sentSmsAt = now;
    if (args.error) patch.error = args.error.slice(0, 500);
    await ctx.db.patch(args.requestId, patch);
  },
});

export const auditRequest = mutation({
  args: {
    sessionId: v.id("sessions"),
    action: v.string(),
    metadata: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: args.action,
      resourceType: "session",
      resourceId: String(args.sessionId),
      metadata: args.metadata ? args.metadata.slice(0, 5000) : undefined,
      createdAt: Date.now(),
    });
  },
});

export const submitByToken = mutation({
  args: {
    token: v.string(),
    rating: v.number(),
    feltHeard: v.boolean(),
    freeText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const req = await ctx.db
      .query("sessionFeedbackRequests")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!req) throw new ConvexError("Invalid link.");

    const existing = await ctx.db
      .query("sessionFeedbackResponses")
      .withIndex("by_request", (q) => q.eq("requestId", req._id))
      .unique();
    if (existing) return { ok: true };

    const rating = Math.max(1, Math.min(5, Math.floor(args.rating)));
    const now = Date.now();
    const id = await ctx.db.insert("sessionFeedbackResponses", {
      requestId: req._id,
      sessionId: req.sessionId,
      appointmentId: req.appointmentId,
      patientId: req.patientId,
      therapistId: req.therapistId,
      rating,
      feltHeard: args.feltHeard,
      freeText: args.freeText?.trim().slice(0, 4000),
      createdAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: "anonymous",
      action: "feedback.submitted",
      resourceType: "session",
      resourceId: String(req.sessionId),
      metadata: JSON.stringify({ rating, feltHeard: args.feltHeard }).slice(
        0,
        5000,
      ),
      createdAt: now,
    });

    // Low score alert for supervisors/admins.
    if (rating <= 2 || !args.feltHeard) {
      await ctx.scheduler.runAfter(0, api.feedback.notifyLowScore, {
        responseId: id,
      });
    }

    // If the feedback was positive, queue a review request follow-up (best-effort).
    // This should only send a public-review link and must never include PHI.
    if (rating >= 4 && args.feltHeard) {
      const patient = await ctx.db.get(req.patientId);
      const clerkUserId = patient?.clerkUserId;
      if (clerkUserId) {
        await ctx.scheduler.runAfter(0, api.marketingBot.enqueueReviewRequestFromFeedback, {
          clerkUserId,
          patientId: req.patientId,
        });
      }
    }

    return { ok: true };
  },
});

export const notifyLowScore = action({
  args: { responseId: v.id("sessionFeedbackResponses") },
  handler: async (ctx, args) => {
    const resp = await ctx.runQuery(api.feedback.getResponseForAlert, {
      responseId: args.responseId,
    });
    if (!resp) return;

    const emails = await ctx.runQuery(api.feedback.supervisorEmails, {});
    if (!emails.length || !process.env.RESEND_API_KEY) return;

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from:
        process.env.CLINICAL_ALERT_FROM_EMAIL ??
        "Teletherapy <onboarding@resend.dev>",
      to: emails,
      subject: "Low patient feedback score",
      text: `A patient submitted low feedback (rating ${resp.rating}, felt heard: ${resp.feltHeard ? "yes" : "no"}). Session: ${String(resp.sessionId)}. Follow up per policy.`,
    });
  },
});

export const supervisorEmails = query({
  args: {},
  handler: async (ctx) => {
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
  },
});

export const getResponseForAlert = query({
  args: { responseId: v.id("sessionFeedbackResponses") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.responseId);
    if (!row) return null;
    return {
      sessionId: row.sessionId,
      rating: row.rating,
      feltHeard: row.feltHeard,
    };
  },
});

export const therapistAggregate = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    lookbackDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const role = actor.role as string;
    const staff =
      role === "therapist" || role === "supervisor" || role === "admin";
    if (!staff) throw new ConvexError("Not authorized.");

    if (role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== args.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const days = Math.min(
      365,
      Math.max(1, Math.floor(args.lookbackDays ?? 30)),
    );
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const requests = await ctx.db
      .query("sessionFeedbackRequests")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .collect();

    const responses = await ctx.db
      .query("sessionFeedbackResponses")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .collect();

    const responded = responses.length;
    const sent = requests.length;
    const responseRate = sent ? responded / sent : 0;
    const avg = responded
      ? responses.reduce((s, r) => s + r.rating, 0) / responded
      : null;
    const heardRate = responded
      ? responses.filter((r) => r.feltHeard).length / responded
      : null;

    // Trend by day (last 14)
    const buckets: Record<string, { count: number; sum: number }> = {};
    for (const r of responses) {
      const day = new Date(r.createdAt).toISOString().slice(0, 10);
      buckets[day] = buckets[day] ?? { count: 0, sum: 0 };
      buckets[day].count += 1;
      buckets[day].sum += r.rating;
    }
    const trend = Object.entries(buckets)
      .map(([day, v]) => ({ day, avgRating: v.sum / v.count, count: v.count }))
      .sort((a, b) => (a.day < b.day ? -1 : 1))
      .slice(-14);

    return {
      lookbackDays: days,
      sent,
      responded,
      responseRate,
      avgRating: avg,
      heardRate,
      trend,
    };
  },
});

export const summarizeFeedbackForTherapist = action({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    lookbackDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(api.feedback.roleForClerkId, {
      clerkUserId: args.actorClerkUserId,
    });
    if (role !== "admin" && role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new ConvexError("Missing ANTHROPIC_API_KEY.");

    const days = Math.min(
      365,
      Math.max(1, Math.floor(args.lookbackDays ?? 30)),
    );
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const responses = await ctx.runQuery(api.feedback.rawTextForTherapist, {
      therapistId: args.therapistId,
      since,
    });
    const texts = responses
      .map((r: { freeText?: string | undefined }) => r.freeText)
      .filter((t: string | undefined): t is string => Boolean(t))
      .slice(0, 60);
    if (texts.length === 0)
      return { ok: true, summary: "No free-text feedback in this period." };

    const prompt = `You are helping a therapist improve. Summarize recurring themes and actionable patterns in anonymized, non-identifying language.\n\nFeedback:\n- ${texts.join("\n- ")}\n\nReturn:\n1) 3-6 bullet themes\n2) 3 specific action suggestions\n3) Anything to celebrate (1-2 bullets)\n`;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_NOSHOW_MODEL ?? "claude-3-5-sonnet-latest",
        max_tokens: 600,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      content?: Array<{ text?: unknown }>;
    } | null;
    const summaryText = json?.content?.[0]?.text;
    if (!resp.ok || typeof summaryText !== "string")
      throw new ConvexError("Summarization failed.");

    await ctx.runMutation(api.feedback.storeTherapistSummary, {
      therapistId: args.therapistId,
      lookbackDays: days,
      summary: summaryText,
    });
    return { ok: true, summary: summaryText };
  },
});

export const roleForClerkId = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId),
      )
      .unique();
    return (user?.role ?? "patient") as string;
  },
});

export const rawTextForTherapist = query({
  args: { therapistId: v.id("therapists"), since: v.number() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("sessionFeedbackResponses")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.gte(q.field("createdAt"), args.since))
      .collect();
  },
});

export const storeTherapistSummary = mutation({
  args: {
    therapistId: v.id("therapists"),
    lookbackDays: v.number(),
    summary: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("therapistFeedbackSummaries", {
      therapistId: args.therapistId,
      lookbackDays: args.lookbackDays,
      summary: args.summary.slice(0, 8000),
      createdAt: Date.now(),
    });
  },
});
