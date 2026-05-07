import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const PROMPT_VERSION = "reengagement_v1_2026-05-07";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(user.role as AppRole)) throw new ConvexError("Not authorized.");
  return user;
}

function toBasicAuth(user: string, pass: string) {
  const raw = `${user}:${pass}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const maybeBuffer = (globalThis as any).Buffer as
    | undefined
    | { from: (s: string) => { toString: (e: string) => string } };
  if (maybeBuffer?.from) return maybeBuffer.from(raw).toString("base64");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const btoaFn = (globalThis as any).btoa as
    | undefined
    | ((s: string) => string);
  if (btoaFn) return btoaFn(raw);
  throw new Error("Base64 encoding not available.");
}

function normalizeLanguage(value: string | null | undefined) {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return "en";
  return v;
}

function isSpanish(lang: string) {
  return lang === "es" || lang.startsWith("es-");
}

function makeStageMessage(args: {
  stage: "sms_0" | "email_7" | "closing_30";
  patientName: string;
  therapistName?: string | null;
  language: string;
}) {
  const es = isSpanish(args.language);
  if (args.stage === "sms_0") {
    return es
      ? `Hola ${args.patientName} - solo un recordatorio amable. ?Te gustaria programar tu proxima cita, cambiar de terapeuta, o cerrar tu expediente? Responde: PROGRAMAR, CAMBIAR, o CERRAR.`
      : `Hi ${args.patientName} - just a gentle check-in. Would you like to schedule your next visit, switch therapists, or close your chart? Reply: SCHEDULE, SWITCH, or CLOSE.`;
  }
  if (args.stage === "email_7") {
    return es
      ? `Hola ${args.patientName},\n\nNo hemos sabido de ti recientemente y queriamos apoyarte para volver cuando estes listo. Puedes:\n- Programar tu proxima cita\n- Cambiar de terapeuta\n- Cerrar tu expediente\n\nResponde a este correo o envia un SMS con PROGRAMAR, CAMBIAR, o CERRAR.\n`
      : `Hi ${args.patientName},\n\nWe haven't seen you in a little while, and we wanted to make it easy to reconnect when you're ready. You can:\n- Schedule your next visit\n- Switch therapists\n- Close your chart\n\nReply to this email (or text us) with SCHEDULE, SWITCH, or CLOSE.\n`;
  }
  return es
    ? `Hola ${args.patientName},\n\nEstamos cerrando el ciclo de seguimiento porque no recibimos respuesta. Si deseas retomar atencion, puedes responder a este correo o contactarnos para programar.\n`
    : `Hi ${args.patientName},\n\nWe are closing the loop on our follow-up since we haven't heard back. If you'd like to resume care, reply to this email or contact us to schedule.\n`;
}

async function audit(
  ctx: MutationCtx,
  actorClerkUserId: string,
  actionName: string,
  resourceType: string,
  resourceId: string,
  metadata: unknown,
) {
  await ctx.db.insert("auditEvents", {
    actorId: actorClerkUserId,
    action: actionName,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata ?? {}).slice(0, 5000),
    createdAt: Date.now(),
  });
}

type PersonalizationContext = {
  patientDisplayName: string;
  lastVisitUtcMs: number | null;
  therapistDisplayName: string | null;
  treatmentGoalTitles: string[];
};

async function generatePersonalizedCopy(args: {
  context: PersonalizationContext;
  stage: "sms_0" | "email_7" | "closing_30";
  language: string;
}) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const baaOk = process.env.ANTHROPIC_BAA_CONFIRMED === "true";
  const model =
    process.env.ANTHROPIC_REENGAGEMENT_MODEL ?? "claude-3-5-sonnet-latest";

  if (!apiKey || apiKey.includes("<") || !baaOk) {
    return {
      subject: "Checking in",
      body: null as string | null,
      usedAi: false as const,
    };
  }

  // Guardrails: message must be non-PHI, supportive, and actionable.
  const payload = {
    model,
    max_tokens: 500,
    temperature: 0.4,
    system:
      "You write re-engagement outreach for a HIPAA-regulated therapy platform. Output ONLY valid JSON. Do not include PHI. Do not include diagnoses, symptoms, trauma content, medications, or clinical details. Do not mention the patient's treatment goals explicitly; you may allude to 'your goals' in generic terms.",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              promptVersion: PROMPT_VERSION,
              stage: args.stage,
              language: args.language,
              constraints: {
                allowedActions: ["schedule", "switch", "close"],
                replyKeywordsEnglish: ["SCHEDULE", "SWITCH", "CLOSE"],
                replyKeywordsSpanish: ["PROGRAMAR", "CAMBIAR", "CERRAR"],
                noPhi: true,
                style: "warm, respectful, non-judgmental, not salesy",
                length: args.stage === "sms_0" ? "sms" : "email",
              },
              context: {
                patientDisplayName: args.context.patientDisplayName,
                lastVisitUtcMs: args.context.lastVisitUtcMs,
                therapistDisplayName: args.context.therapistDisplayName,
                treatmentGoalTitlesCount:
                  args.context.treatmentGoalTitles.length,
              },
              output: {
                shape:
                  "{ subject: string (for email), body: string (sms or email body) }",
              },
            }),
          },
        ],
      },
    ],
  };

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return {
      subject: "Checking in",
      body: null as string | null,
      usedAi: false as const,
    };
  }

  type AnthropicTextPart = { type: "text"; text: string };
  type AnthropicResp = { content?: AnthropicTextPart[] };
  const body = (await response.json()) as AnthropicResp;
  const text = body.content?.find((p) => p.type === "text")?.text;
  if (!text)
    return {
      subject: "Checking in",
      body: null as string | null,
      usedAi: false as const,
    };
  try {
    const parsed = JSON.parse(text) as { subject?: string; body?: string };
    const subject = String(parsed.subject || "Checking in").slice(0, 120);
    const out = String(parsed.body || "").slice(0, 2000);
    if (!out.trim())
      return { subject, body: null as string | null, usedAi: false as const };
    return { subject, body: out, usedAi: true as const };
  } catch {
    return {
      subject: "Checking in",
      body: null as string | null,
      usedAi: false as const,
    };
  }
}

async function sendSms(to: string, message: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || !(from || messagingServiceSid))
    return {
      status: "skipped" as const,
      providerId: null as string | null,
      error: "missing_twilio_env",
    };
  try {
    const basic = toBasicAuth(sid, token);
    const params = new URLSearchParams();
    params.set("To", to);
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
    if (!resp.ok) throw new Error(`Twilio SMS failed with ${resp.status}`);
    const json = (await resp.json()) as { sid?: string };
    return {
      status: "sent" as const,
      providerId: json.sid ?? null,
      error: null as string | null,
    };
  } catch (err) {
    return {
      status: "failed" as const,
      providerId: null as string | null,
      error: err instanceof Error ? err.message : "sms_failed",
    };
  }
}

async function sendEmail(args: {
  to: string;
  subject: string;
  text: string;
  from?: string;
}) {
  if (!process.env.RESEND_API_KEY)
    return {
      status: "skipped" as const,
      providerId: null as string | null,
      error: "missing_resend_key",
    };
  try {
    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const respUnknown = await resend.emails.send({
      from:
        args.from ??
        process.env.REENGAGEMENT_FROM_EMAIL ??
        "Teletherapy <care@resend.dev>",
      to: args.to,
      subject: args.subject,
      text: args.text,
    });
    // Resend response shape may vary; store best-effort id.
    const resp = respUnknown as unknown as {
      data?: { id?: string };
      id?: string;
    };
    const providerId = resp.data?.id ?? resp.id ?? null;
    return {
      status: "sent" as const,
      providerId,
      error: null as string | null,
    };
  } catch (err) {
    return {
      status: "failed" as const,
      providerId: null as string | null,
      error: err instanceof Error ? err.message : "email_failed",
    };
  }
}

async function getPatientUserSettings(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string | null | undefined,
) {
  if (!clerkUserId) return null;
  return await ctx.db
    .query("userSettings")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function getLastCompletedVisitUtcMs(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  // Scan the most recent N appointments for a completed status.
  const recent = await ctx.db
    .query("appointments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(25);
  const row = recent.find((r) => r.status === "completed");
  return row ? row.startsAt : null;
}

async function getTreatmentGoalTitles(
  ctx: QueryCtx | MutationCtx,
  planId: Id<"treatmentPlans">,
) {
  const goals = await ctx.db
    .query("treatmentPlanGoals")
    .withIndex("by_plan", (q) => q.eq("planId", planId))
    .order("desc")
    .take(25);
  return goals.map((g) => g.title).filter(Boolean);
}

function classifyReengagementIntent(text: string, lang: string) {
  const t = (text ?? "").trim().toLowerCase();
  const es = isSpanish(lang);
  if (!t) return "unknown" as const;
  const schedule = es
    ? ["programar", "cita", "agendar"]
    : ["schedule", "book", "appointment"];
  const sw = es
    ? ["cambiar", "otro terapeuta"]
    : ["switch", "different therapist", "change therapist"];
  const close = es
    ? ["cerrar", "cerrar expediente"]
    : ["close", "discharge", "stop"];
  if (schedule.some((v) => t.includes(v))) return "schedule" as const;
  if (sw.some((v) => t.includes(v))) return "switch" as const;
  if (close.some((v) => t.includes(v))) return "close" as const;
  return "unknown" as const;
}

function classifyLapseCause(text: string, lang: string) {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return "unknown" as const;
  const es = isSpanish(lang);

  const financial = es
    ? ["caro", "dinero", "costo", "copago", "factura", "pagar"]
    : ["cost", "money", "expensive", "copay", "bill", "pay"];
  const scheduling = es
    ? ["horario", "trabajo", "tiempo", "no puedo", "agenda"]
    : ["schedule", "time", "busy", "work", "can't make", "availability"];
  const fit = es
    ? ["no es para mi", "no me gusto", "no me siento comodo", "no encajo"]
    : ["not a fit", "didn't click", "not comfortable", "doesn't work for me"];
  const life = es
    ? ["mudanza", "familia", "enfermedad", "viaje", "cambio"]
    : [
        "moved",
        "family",
        "sick",
        "illness",
        "travel",
        "life happened",
        "change",
      ];

  if (financial.some((v) => t.includes(v))) return "financial" as const;
  if (scheduling.some((v) => t.includes(v))) return "scheduling" as const;
  if (fit.some((v) => t.includes(v))) return "clinical_fit" as const;
  if (life.some((v) => t.includes(v))) return "life_events" as const;
  return "other" as const;
}

export const listOutreachForStaff = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, args.limit ?? 50));
    const rows = await ctx.db
      .query("reengagementOutreach")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
    return rows;
  },
});

export const getOpenResponsesForStaff = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, args.limit ?? 50));
    const rows = await ctx.db
      .query("reengagementOutreach")
      .withIndex("by_status_updatedAt", (q) => q.eq("status", "responded"))
      .order("desc")
      .take(limit);
    return rows;
  },
});

export const getCampaignMetrics = query({
  args: {
    actorClerkUserId: v.string(),
    startUtcMs: v.optional(v.number()),
    endUtcMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const now = Date.now();
    const end = typeof args.endUtcMs === "number" ? args.endUtcMs : now;
    const start =
      typeof args.startUtcMs === "number"
        ? args.startUtcMs
        : end - 90 * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("reengagementOutreach")
      .withIndex("by_created_at")
      .order("desc")
      .take(1500);

    const windowed = rows.filter(
      (r) => r.createdAt >= start && r.createdAt < end,
    );
    const contactedPatients = new Set(windowed.map((r) => r.patientId));
    const respondedPatients = new Set(
      windowed.filter((r) => r.status === "responded").map((r) => r.patientId),
    );

    const respondedSchedule = windowed.filter(
      (r) => r.status === "responded" && r.responseIntent === "schedule",
    ).length;

    const totalOutreachSent = windowed.filter(
      (r) => r.status === "sent" || r.status === "responded",
    ).length;
    const reactivationRate =
      contactedPatients.size > 0
        ? respondedPatients.size / contactedPatients.size
        : 0;

    return {
      startUtcMs: start,
      endUtcMs: end,
      uniquePatientsContacted: contactedPatients.size,
      uniquePatientsResponded: respondedPatients.size,
      totalOutreachSent,
      respondedSchedule,
      reactivationRate,
    };
  },
});

export const runDailyReengagementNow = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    await ctx.scheduler.runAfter(
      0,
      internal.reengagement.internalDailyReengagement,
      {},
    );
    await audit(
      ctx,
      args.actorClerkUserId,
      "reengagement_run_manual",
      "system",
      "reengagement",
      { at: Date.now() },
    );
    return { ok: true };
  },
});

export const markPatientDoNotContact = mutation({
  args: {
    actorClerkUserId: v.string(),
    targetClerkUserId: v.string(),
    doNotContact: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.targetClerkUserId),
      )
      .unique();
    if (!settings) throw new ConvexError("Settings not found.");
    await ctx.db.patch(settings._id, {
      doNotContact: args.doNotContact,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "patient_do_not_contact_set",
      "userSettings",
      settings._id,
      {
        clerkUserId: args.targetClerkUserId,
        doNotContact: args.doNotContact,
      },
    );
    return { ok: true };
  },
});

export const recordInboundResponse = mutation({
  args: { clerkUserId: v.string(), fromPhone: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    // Find the most recent outreach for this patient that is still awaiting response.
    const last = await ctx.db
      .query("reengagementOutreach")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId),
      )
      .order("desc")
      .take(5);
    const open =
      last.find((r) => r.status === "sent" || r.status === "pending") ??
      last[0];
    if (!open) return { ok: true };

    const settings = await getPatientUserSettings(ctx, args.clerkUserId);
    const lang = normalizeLanguage(settings?.preferredLanguage);
    const intent = classifyReengagementIntent(args.body, lang);
    const cause = classifyLapseCause(args.body, lang);

    await ctx.db.patch(open._id, {
      status: "responded",
      responseBody: args.body.slice(0, 2000),
      responseIntent: intent,
      responseCause: cause,
      respondedAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.clerkUserId,
      action: "reengagement_response_received",
      resourceType: "reengagementOutreach",
      resourceId: open._id,
      metadata: JSON.stringify({
        channel: "sms",
        from: args.fromPhone,
        intent,
      }).slice(0, 5000),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const internalDailyReengagement = internalAction({
  args: {},
  handler: async (ctx) => {
    // Safety gate: internal jobs should be explicitly enabled for this environment.
    if (
      !process.env.CONVEX_INTERNAL_JOB_KEY ||
      process.env.CONVEX_INTERNAL_JOB_KEY.includes("<")
    )
      return;

    const now = Date.now();
    const sixtyDays = 60 * 24 * 60 * 60 * 1000;
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;

    // Start from active treatment plans so we don't re-engage closed charts.
    const activePlans = await ctx.runQuery(
      internal.reengagement.listActivePlans,
      {},
    );

    for (const plan of activePlans) {
      const patient = await ctx.runQuery(
        internal.reengagement.loadPatientForPlan,
        { patientId: plan.patientId },
      );
      if (!patient) continue;
      if (patient.status === "archived") continue;

      const settings = await ctx.runQuery(internal.reengagement.loadSettings, {
        clerkUserId: patient.clerkUserId ?? null,
      });
      if (settings?.doNotContact) continue;
      if (
        !(settings?.notificationSms ?? true) &&
        !(settings?.notificationEmail ?? true)
      )
        continue;

      const lastVisit = await ctx.runQuery(
        internal.reengagement.getLastCompletedVisit,
        { patientId: patient._id },
      );
      if (!lastVisit) continue;
      if (now - lastVisit < sixtyDays) continue;

      // If they already have a future appointment, don't re-engage.
      const upcoming = await ctx.runQuery(internal.reengagement.hasUpcoming, {
        patientId: patient._id,
      });
      if (upcoming) continue;

      const existing = await ctx.runQuery(
        internal.reengagement.getLatestOutreach,
        { clerkUserId: patient.clerkUserId ?? null },
      );

      // Determine stage based on time since last sent.
      const stage = !existing
        ? ("sms_0" as const)
        : existing.stage === "sms_0" &&
            existing.sentAt &&
            now - existing.sentAt >= sevenDays &&
            existing.status === "sent"
          ? ("email_7" as const)
          : existing.stage === "email_7" &&
              existing.sentAt &&
              now - existing.sentAt >= thirtyDays &&
              existing.status === "sent"
            ? ("closing_30" as const)
            : null;

      if (!stage) continue;

      const patientName = patient.displayName || "there";
      const lang = normalizeLanguage(settings?.preferredLanguage);

      const goals = await ctx.runQuery(internal.reengagement.loadGoalTitles, {
        planId: plan._id,
      });
      const therapist = plan.therapistId
        ? await ctx.runQuery(internal.reengagement.loadTherapist, {
            therapistId: plan.therapistId,
          })
        : null;
      const therapistName = therapist?.displayName ?? null;

      const baseline = makeStageMessage({
        stage,
        patientName,
        therapistName,
        language: lang,
      });
      const ai = await generatePersonalizedCopy({
        context: {
          patientDisplayName: patientName,
          lastVisitUtcMs: lastVisit,
          therapistDisplayName: therapistName,
          treatmentGoalTitles: goals,
        },
        stage,
        language: lang,
      });

      const body = (ai.body ?? baseline).trim();
      const subject =
        stage === "email_7" || stage === "closing_30"
          ? ai.subject ||
            (stage === "closing_30" ? "Closing the loop" : "Checking in")
          : ai.subject || "Checking in";

      // Record first (idempotency-ish).
      const outreachId = await ctx.runMutation(
        internal.reengagement.insertOutreach,
        {
          patientId: patient._id,
          clerkUserId: patient.clerkUserId ?? null,
          planId: plan._id,
          stage,
          language: lang,
          messageSubject: stage === "sms_0" ? null : subject,
          messageBody: body,
          usedAi: ai.usedAi,
        },
      );

      // Send the selected channel.
      if (stage === "sms_0") {
        if (!settings?.notificationSms || !settings?.phone) {
          await ctx.runMutation(internal.reengagement.markOutreachSkipped, {
            outreachId,
            reason: "sms_disabled_or_missing_phone",
          });
          continue;
        }
        const resp = await sendSms(settings.phone, body);
        if (resp.status === "sent") {
          await ctx.runMutation(internal.reengagement.markOutreachSent, {
            outreachId,
            providerMessageId: resp.providerId,
            channel: "sms",
          });
        } else if (resp.status === "skipped") {
          await ctx.runMutation(internal.reengagement.markOutreachSkipped, {
            outreachId,
            reason: resp.error ?? "skipped",
          });
        } else {
          await ctx.runMutation(internal.reengagement.markOutreachFailed, {
            outreachId,
            error: resp.error ?? "failed",
          });
        }
      } else {
        if (!settings?.notificationEmail || !patient.email) {
          await ctx.runMutation(internal.reengagement.markOutreachSkipped, {
            outreachId,
            reason: "email_disabled_or_missing_email",
          });
          continue;
        }
        const from =
          process.env.REENGAGEMENT_FROM_EMAIL ??
          "Teletherapy <care@resend.dev>";
        const resp = await sendEmail({
          to: patient.email,
          subject,
          text: body,
          from,
        });
        if (resp.status === "sent") {
          await ctx.runMutation(internal.reengagement.markOutreachSent, {
            outreachId,
            providerMessageId: resp.providerId,
            channel: "email",
          });
        } else if (resp.status === "skipped") {
          await ctx.runMutation(internal.reengagement.markOutreachSkipped, {
            outreachId,
            reason: resp.error ?? "skipped",
          });
        } else {
          await ctx.runMutation(internal.reengagement.markOutreachFailed, {
            outreachId,
            error: resp.error ?? "failed",
          });
        }
      }
    }
  },
});

// Internal helpers: keep "scan" queries separate so the action stays small.
export const listActivePlans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_status_updatedAt", (q) => q.eq("status", "active"))
      .order("desc")
      .take(500);
    return rows;
  },
});

export const loadPatientForPlan = internalQuery({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.patientId);
  },
});

export const loadTherapist = internalQuery({
  args: { therapistId: v.id("therapists") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.therapistId);
  },
});

export const loadSettings = internalQuery({
  args: { clerkUserId: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    if (!args.clerkUserId) return null;
    return await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId ?? ""),
      )
      .unique();
  },
});

export const getLastCompletedVisit = internalQuery({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => {
    return await getLastCompletedVisitUtcMs(ctx, args.patientId);
  },
});

export const hasUpcoming = internalQuery({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const now = Date.now();
    const upcoming = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .filter((q) => q.gte(q.field("startsAt"), now))
      .take(1);
    return upcoming.length > 0;
  },
});

export const getLatestOutreach = internalQuery({
  args: { clerkUserId: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    if (!args.clerkUserId) return null;
    const rows = await ctx.db
      .query("reengagementOutreach")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId ?? ""),
      )
      .order("desc")
      .take(1);
    return rows[0] ?? null;
  },
});

export const loadGoalTitles = internalQuery({
  args: { planId: v.id("treatmentPlans") },
  handler: async (ctx, args) => {
    return await getTreatmentGoalTitles(ctx, args.planId);
  },
});

export const insertOutreach = internalMutation({
  args: {
    patientId: v.id("patients"),
    clerkUserId: v.union(v.string(), v.null()),
    planId: v.id("treatmentPlans"),
    stage: v.union(
      v.literal("sms_0"),
      v.literal("email_7"),
      v.literal("closing_30"),
    ),
    language: v.string(),
    messageSubject: v.union(v.string(), v.null()),
    messageBody: v.string(),
    usedAi: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("reengagementOutreach", {
      patientId: args.patientId,
      clerkUserId: args.clerkUserId,
      planId: args.planId,
      stage: args.stage,
      language: args.language,
      channel: null,
      status: "pending",
      messageSubject: args.messageSubject,
      messageBody: args.messageBody.slice(0, 5000),
      usedAi: args.usedAi,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const markOutreachSent = internalMutation({
  args: {
    outreachId: v.id("reengagementOutreach"),
    providerMessageId: v.union(v.string(), v.null()),
    channel: v.union(v.literal("sms"), v.literal("email")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.outreachId, {
      status: "sent",
      channel: args.channel,
      providerMessageId: args.providerMessageId,
      sentAt: now,
      updatedAt: now,
    });
  },
});

export const markOutreachSkipped = internalMutation({
  args: { outreachId: v.id("reengagementOutreach"), reason: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.outreachId, {
      status: "skipped",
      error: args.reason.slice(0, 500),
      updatedAt: now,
    });
  },
});

export const markOutreachFailed = internalMutation({
  args: { outreachId: v.id("reengagementOutreach"), error: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.outreachId, {
      status: "failed",
      error: args.error.slice(0, 500),
      updatedAt: now,
    });
  },
});
