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
import { api } from "./_generated/api";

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

function normalizeTime(value: string | undefined, fallback: string) {
  const v = (value ?? "").trim();
  if (/^\d{2}:\d{2}$/.test(v)) return v;
  return fallback;
}

function isQuietHours(args: {
  zone: string;
  quietStart: string;
  quietEnd: string;
  whenUtcMs: number;
}) {
  const local = DateTime.fromMillis(args.whenUtcMs, { zone: "utc" }).setZone(
    args.zone,
  );
  const [sh, sm] = args.quietStart.split(":").map(Number);
  const [eh, em] = args.quietEnd.split(":").map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  const curMin = local.hour * 60 + local.minute;

  // Quiet window crosses midnight (e.g., 21:00 -> 08:00).
  if (startMin > endMin) {
    return curMin >= startMin || curMin < endMin;
  }
  return curMin >= startMin && curMin < endMin;
}

function makeWarmReminder(args: {
  kind: string;
  patientName: string;
  therapistName: string;
  startUtcMs: number;
  zone: string;
  joinUrl?: string | null;
  language?: string | null;
}) {
  const local = DateTime.fromMillis(args.startUtcMs, { zone: "utc" }).setZone(
    args.zone,
  );
  const time = local.toLocaleString(DateTime.TIME_SIMPLE);
  const date = local.toLocaleString(DateTime.DATE_MED);
  const lang = (args.language ?? "en").toLowerCase();
  const isEs = lang === "es" || lang.startsWith("es-");

  if (args.kind === "join_10m") {
    return (
      isEs
        ? `Hola ${args.patientName} - tu sesión con ${args.therapistName} empieza en unos 10 minutos (${time}). Entra aquí: ${args.joinUrl ?? ""}`
        : `Hi ${args.patientName} - your session with ${args.therapistName} starts in about 10 minutes (${time}). Tap to join: ${args.joinUrl ?? ""}`
    ).trim();
  }

  if (args.kind === "start") {
    return (
      isEs
        ? `Hola ${args.patientName} - ya estamos listos para tu sesión con ${args.therapistName}. ${args.joinUrl ? `Entra aquí: ${args.joinUrl}` : ""}`
        : `Hi ${args.patientName} - we're ready for you now for your session with ${args.therapistName}. ${args.joinUrl ? `Join here: ${args.joinUrl}` : ""}`
    ).trim();
  }

  if (args.kind === "1h") {
    return isEs
      ? `Hola ${args.patientName} - te esperamos hoy a las ${time} con ${args.therapistName}. Responde SI para confirmar o CAMBIAR para reprogramar.`
      : `Hi ${args.patientName} - looking forward to seeing you at ${time} today with ${args.therapistName}. Reply YES to confirm, or RESCHEDULE if you need to move it.`;
  }

  if (args.kind === "risk_extra") {
    return isEs
      ? `Hola ${args.patientName} - solo confirmando tu sesión de las ${time} con ${args.therapistName}. Responde SI para confirmar o CAMBIAR para reprogramar.`
      : `Hi ${args.patientName} - just checking in about your ${time} session with ${args.therapistName}. Reply YES to confirm, or RESCHEDULE if you need to move it.`;
  }

  if (args.kind === "risk_4h") {
    return isEs
      ? `Hola ${args.patientName} - tu sesión con ${args.therapistName} es hoy a las ${time}. ¿Todo bien para asistir? Responde SI o CAMBIAR.`
      : `Hi ${args.patientName} - your session with ${args.therapistName} is today at ${time}. Still good for you? Reply YES or RESCHEDULE.`;
  }

  if (args.kind === "risk_2h") {
    return isEs
      ? `Hola ${args.patientName} - tu sesión es en ~2 horas (${time}). Si necesitas reprogramar, responde CAMBIAR.`
      : `Hi ${args.patientName} - your session is in ~2 hours (${time}). If you need to reschedule, reply RESCHEDULE.`;
  }

  if (args.kind === "reschedule_offer") {
    return isEs
      ? `Hola ${args.patientName} - si hoy se complica, podemos reprogramar. Responde CAMBIAR y te ayudamos.`
      : `Hi ${args.patientName} - if today is getting hard, we can reschedule. Reply RESCHEDULE and we'll help.`;
  }

  if (args.kind === "running_late") {
    return isEs
      ? `Hola ${args.patientName} - aviso rápido: ${args.therapistName} va un poco tarde para tu sesión de las ${time}. Gracias por tu paciencia.`
      : `Hi ${args.patientName} - quick update: ${args.therapistName} is running a bit late for your ${time} session. Thanks for your patience.`;
  }

  if (args.kind === "24h") {
    return isEs
      ? `Hola ${args.patientName} - recordatorio: tienes cita el ${date} a las ${time} con ${args.therapistName}. Responde SI para confirmar o CAMBIAR para reprogramar.`
      : `Hi ${args.patientName} - just a quick reminder: you're scheduled for ${date} at ${time} with ${args.therapistName}. Reply YES to confirm, or RESCHEDULE if needed.`;
  }

  return isEs
    ? `Hola ${args.patientName} - recordatorio de tu cita a las ${time} con ${args.therapistName}.`
    : `Hi ${args.patientName} - reminder for your appointment at ${time} with ${args.therapistName}.`;
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

export const scheduleForAppointment = mutation({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return;
    if (appt.status !== "scheduled") return;

    const now = Date.now();

    const patient = await ctx.db.get(appt.patientId);
    if (!patient) return;

    const settings = patient.clerkUserId
      ? await ctx.db
          .query("userSettings")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", patient.clerkUserId ?? ""),
          )
          .unique()
      : null;

    const timezone = settings?.timezone ?? "America/New_York";
    const quietStart = normalizeTime(settings?.quietHoursStartLocal, "21:00");
    const quietEnd = normalizeTime(settings?.quietHoursEndLocal, "08:00");

    const allowReminders = settings?.appointmentReminders ?? true;
    const allowEmail = settings?.notificationEmail ?? true;
    const allowSms = settings?.notificationSms ?? true;
    const highTouchOptOut = settings?.highTouchRemindersOptOut ?? false;

    if (!allowReminders) {
      return;
    }

    // High-risk cadence based on recent missed pattern.
    const stats = await ctx.db
      .query("patientAppointmentStats")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .unique();
    const missedRecent = (stats?.lastFiveOutcomes ?? []).filter(
      (v) => v === "no_show" || v === "late_cancel",
    ).length;
    const highRisk = missedRecent >= 2 || (stats?.noShowCount ?? 0) >= 2;

    const joinUrlBase =
      process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
    const joinUrl = joinUrlBase
      ? `${joinUrlBase}/patient/appointments?join=${appt._id}`
      : undefined;

    const schedule = [
      { kind: "24h", at: appt.startsAt - 24 * 60 * 60 * 1000 },
      { kind: "1h", at: appt.startsAt - 60 * 60 * 1000 },
      { kind: "join_10m", at: appt.startsAt - 10 * 60 * 1000 },
      { kind: "start", at: appt.startsAt },
    ];

    const prediction = await ctx.db
      .query("appointmentNoShowPredictions")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", appt._id))
      .order("desc")
      .take(1);
    const predictedP =
      prediction[0]?.expiresAt && prediction[0].expiresAt > now
        ? (prediction[0].probability ?? null)
        : null;
    const predictedHighRisk =
      typeof predictedP === "number" && predictedP >= 0.4;
    const predictedMediumRisk =
      typeof predictedP === "number" && predictedP >= 0.25 && predictedP < 0.4;

    if (
      !highTouchOptOut &&
      (highRisk || predictedHighRisk || predictedMediumRisk)
    ) {
      schedule.push({
        kind: "risk_4h",
        at: appt.startsAt - 4 * 60 * 60 * 1000,
      });
    }

    if (!highTouchOptOut && (highRisk || predictedHighRisk)) {
      schedule.push({
        kind: "reschedule_offer",
        at: appt.startsAt - 6 * 60 * 60 * 1000,
      });
      schedule.push({
        kind: "risk_extra",
        at: appt.startsAt - 2 * 60 * 60 * 1000,
      });
      schedule.push({
        kind: "risk_2h",
        at: appt.startsAt - 2 * 60 * 60 * 1000,
      });

      // Optional: front-desk phone call for high-risk patients, handled via Retell.
      if (
        process.env.RETELL_API_KEY &&
        process.env.RETELL_PHONE_NUMBER &&
        (settings?.notificationSms ?? false)
      ) {
        await ctx.scheduler.runAt(
          Math.max(Date.now() + 60_000, appt.startsAt - 4 * 60 * 60 * 1000),
          api.reminders.triggerHighRiskCall,
          {
            appointmentId: appt._id,
          },
        );
      }
    }

    for (const item of schedule) {
      if (item.at <= Date.now() - 60_000) continue;

      // We always schedule the job; channel-level rules will skip at send time.
      await ctx.scheduler.runAt(item.at, api.reminders.sendScheduledReminder, {
        appointmentId: appt._id,
        kind: item.kind,
        timezone,
        quietStart,
        quietEnd,
        allowEmail,
        allowSms,
        joinUrl,
      });
    }
  },
});

export const triggerHighRiskCall = action({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const appt = await ctx.runQuery(api.reminders.reminderPayload, {
      appointmentId: args.appointmentId,
      kind: "risk_call",
      timezone: "utc",
      joinUrl: undefined,
    });
    if (!appt) return;
    if (!appt.phone) return;

    const apiKey = process.env.RETELL_API_KEY;
    const fromNumber = process.env.RETELL_PHONE_NUMBER;
    if (!apiKey || !fromNumber) return;

    const agentId = process.env.RETELL_FRONTDESK_AGENT_ID;
    if (!agentId) return;

    // See Retell docs: POST https://api.retellai.com/v2/create-phone-call
    const payload = {
      from_number: fromNumber,
      to_number: appt.phone,
      override_agent_id: agentId,
      metadata: {
        appointmentId: String(appt.appointmentId),
        kind: "high_risk_noshow",
      },
    };

    try {
      const resp = await fetch(
        "https://api.retellai.com/v2/create-phone-call",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );

      await ctx.runMutation(api.reminders.recordCallAttempt, {
        appointmentId: appt.appointmentId as Id<"appointments">,
        patientId: appt.patientId as Id<"patients">,
        therapistId: appt.therapistId as Id<"therapists">,
        ok: resp.ok,
        status: resp.status,
      });
    } catch (err) {
      await ctx.runMutation(api.reminders.recordCallAttempt, {
        appointmentId: appt.appointmentId as Id<"appointments">,
        patientId: appt.patientId as Id<"patients">,
        therapistId: appt.therapistId as Id<"therapists">,
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : "call_failed",
      });
    }
  },
});

export const recordCallAttempt = mutation({
  args: {
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    ok: v.boolean(),
    status: v.number(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: "noshow.call_attempt",
      resourceType: "appointment",
      resourceId: args.appointmentId,
      metadata: JSON.stringify({
        ok: args.ok,
        status: args.status,
        error: args.error ?? null,
      }),
      createdAt: Date.now(),
    });
  },
});

export const markRunningLate = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    runningLate: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role === "patient") throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");
    if (appt.status !== "scheduled") return;

    const now = Date.now();
    await ctx.db.patch(appt._id, {
      runningLateAt: args.runningLate ? now : undefined,
      updatedAt: now,
    });

    await ctx.db.insert("appointmentEvents", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "reminder_sent",
      note: args.runningLate ? "running_late_on" : "running_late_off",
      createdAt: now,
    });

    if (args.runningLate) {
      await ctx.scheduler.runAfter(
        0,
        api.reminders.sendRunningLateNotification,
        {
          appointmentId: appt._id,
        },
      );
    }
  },
});

export const sendRunningLateNotification = action({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const appt = await ctx.runQuery(api.reminders.reminderPayload, {
      appointmentId: args.appointmentId,
      kind: "running_late",
      timezone: "America/New_York",
      joinUrl: undefined,
    });
    if (!appt) return;

    const message = makeWarmReminder({
      kind: "running_late",
      patientName: appt.patientName,
      therapistName: appt.therapistName,
      startUtcMs: appt.startUtcMs,
      zone: appt.timezone,
      joinUrl: null,
    });

    // Reuse the reminder sender by calling sendScheduledReminder with channel allow flags.
    await ctx.runAction(api.reminders.sendOneOffReminder, {
      appointmentId: args.appointmentId,
      kind: "running_late",
      message,
    });
  },
});

export const sendOneOffReminder = action({
  args: {
    appointmentId: v.id("appointments"),
    kind: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(api.reminders.reminderPayload, {
      appointmentId: args.appointmentId,
      kind: args.kind,
      timezone: "utc",
      joinUrl: undefined,
    });
    if (!payload) return;

    // Send immediately, but still respect quiet hours for SMS.
    await ctx.runAction(api.reminders.sendScheduledReminder, {
      appointmentId: args.appointmentId,
      kind: args.kind,
      timezone: payload.timezone,
      quietStart: payload.quietStart,
      quietEnd: payload.quietEnd,
      allowEmail: payload.allowEmail,
      allowSms: payload.allowSms,
      joinUrl: undefined,
    });
  },
});

export const reminderPayload = query({
  args: {
    appointmentId: v.id("appointments"),
    kind: v.string(),
    timezone: v.string(),
    joinUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;
    if (appt.status !== "scheduled") return null;

    const patient = await ctx.db.get(appt.patientId);
    const therapist = await ctx.db.get(appt.therapistId);
    if (!patient || !therapist) return null;

    const appUser = patient.clerkUserId
      ? await getAppUser(ctx, patient.clerkUserId)
      : null;
    const settings = patient.clerkUserId
      ? await ctx.db
          .query("userSettings")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", patient.clerkUserId ?? ""),
          )
          .unique()
      : null;

    return {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      patientClerkUserId: patient.clerkUserId ?? null,
      patientName:
        (appUser?.firstName?.trim() || patient.displayName || "there").split(
          /\s+/,
        )[0] ?? "there",
      therapistName: therapist.displayName ?? "your therapist",
      startUtcMs: appt.startsAt,
      timezone: settings?.timezone ?? args.timezone,
      quietStart: normalizeTime(settings?.quietHoursStartLocal, "21:00"),
      quietEnd: normalizeTime(settings?.quietHoursEndLocal, "08:00"),
      allowEmail: settings?.notificationEmail ?? true,
      allowSms: settings?.notificationSms ?? true,
      allowReminders: settings?.appointmentReminders ?? true,
      email: appUser?.email ?? null,
      phone: settings?.phone ?? null,
      expoPushToken: settings?.expoPushToken ?? null,
      joinUrl: args.joinUrl ?? null,
      kind: args.kind,
    };
  },
});

export const recordDelivery = mutation({
  args: {
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    kind: v.string(),
    channel: v.union(v.literal("sms"), v.literal("email"), v.literal("push")),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    scheduledFor: v.number(),
    sentAt: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("notificationDeliveries")
      .withIndex("by_appointment_kind_channel", (q) =>
        q
          .eq("appointmentId", args.appointmentId)
          .eq("kind", args.kind)
          .eq("channel", args.channel),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        scheduledFor: args.scheduledFor,
        sentAt: args.sentAt,
        error: args.error,
        updatedAt: now,
      });
      return;
    }

    await ctx.db.insert("notificationDeliveries", {
      appointmentId: args.appointmentId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      kind: args.kind,
      channel: args.channel,
      status: args.status,
      scheduledFor: args.scheduledFor,
      sentAt: args.sentAt,
      error: args.error,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const sendScheduledReminder = action({
  args: {
    appointmentId: v.id("appointments"),
    kind: v.string(),
    timezone: v.string(),
    quietStart: v.string(),
    quietEnd: v.string(),
    allowEmail: v.boolean(),
    allowSms: v.boolean(),
    joinUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const scheduledFor = Date.now();
    const payload = await ctx.runQuery(api.reminders.reminderPayload, {
      appointmentId: args.appointmentId,
      kind: args.kind,
      timezone: args.timezone,
      joinUrl: args.joinUrl,
    });
    if (!payload) return;
    if (!payload.allowReminders) return;

    const message = makeWarmReminder({
      kind: payload.kind,
      patientName: payload.patientName,
      therapistName: payload.therapistName,
      startUtcMs: payload.startUtcMs,
      zone: payload.timezone,
      joinUrl: payload.joinUrl,
    });

    let emailStatus: "sent" | "skipped" | "failed" = "skipped";
    let smsStatus: "sent" | "skipped" | "failed" = "skipped";
    let lastError: string | undefined;

    // Email
    if (
      args.allowEmail &&
      payload.allowEmail &&
      payload.email &&
      process.env.RESEND_API_KEY
    ) {
      try {
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        await resend.emails.send({
          from:
            process.env.APPOINTMENT_FROM_EMAIL ??
            "Teletherapy <appointments@resend.dev>",
          to: payload.email,
          subject: "Appointment reminder",
          text: message,
        });
        emailStatus = "sent";
      } catch (err) {
        emailStatus = "failed";
        lastError = err instanceof Error ? err.message : "Email failed";
      }
    }

    // SMS (quiet hours respected)
    const quiet = isQuietHours({
      zone: args.timezone,
      quietStart: args.quietStart,
      quietEnd: args.quietEnd,
      whenUtcMs: Date.now(),
    });

    if (args.allowSms && payload.allowSms && payload.phone && !quiet) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
      if (sid && token && (from || messagingServiceSid)) {
        try {
          const basic = toBasicAuth(sid, token);
          const params = new URLSearchParams();
          params.set("To", payload.phone);
          params.set("Body", message);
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
          smsStatus = "sent";
        } catch (err) {
          smsStatus = "failed";
          lastError = err instanceof Error ? err.message : "SMS failed";
        }
      }
    } else if (quiet) {
      smsStatus = "skipped";
    }

    // Expo push (best-effort; will be a no-op until a mobile app registers tokens)
    let pushDelivery: "sent" | "skipped" | "failed" = "skipped";
    if (process.env.EXPO_PUSH_ENABLED === "true" && payload.expoPushToken) {
      try {
        const resp = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: payload.expoPushToken,
            title: "Appointment reminder",
            body: message,
            data: {
              appointmentId: payload.appointmentId,
              kind: payload.kind,
              joinUrl: payload.joinUrl ?? null,
            },
          }),
        });
        if (!resp.ok) throw new Error(`Expo push failed with ${resp.status}`);
        pushDelivery = "sent";
      } catch (err) {
        pushDelivery = "failed";
        lastError = err instanceof Error ? err.message : "Push failed";
      }
    }

    await ctx.runMutation(api.reminders.recordDelivery, {
      appointmentId: payload.appointmentId,
      patientId: payload.patientId,
      therapistId: payload.therapistId,
      kind: payload.kind,
      channel: "email",
      status:
        emailStatus === "sent"
          ? "sent"
          : emailStatus === "failed"
            ? "failed"
            : "skipped",
      scheduledFor,
      sentAt: emailStatus === "sent" ? Date.now() : undefined,
      error: emailStatus === "failed" ? lastError : undefined,
    });

    await ctx.runMutation(api.reminders.recordDelivery, {
      appointmentId: payload.appointmentId,
      patientId: payload.patientId,
      therapistId: payload.therapistId,
      kind: payload.kind,
      channel: "sms",
      status:
        smsStatus === "sent"
          ? "sent"
          : smsStatus === "failed"
            ? "failed"
            : "skipped",
      scheduledFor,
      sentAt: smsStatus === "sent" ? Date.now() : undefined,
      error: smsStatus === "failed" ? lastError : undefined,
    });

    await ctx.runMutation(api.reminders.recordDelivery, {
      appointmentId: payload.appointmentId,
      patientId: payload.patientId,
      therapistId: payload.therapistId,
      kind: payload.kind,
      channel: "push",
      status:
        pushDelivery === "sent"
          ? "sent"
          : pushDelivery === "failed"
            ? "failed"
            : "skipped",
      scheduledFor,
      sentAt: pushDelivery === "sent" ? Date.now() : undefined,
      error: pushDelivery === "failed" ? lastError : undefined,
    });

    // Track as an appointment event (for audit surface).
    await ctx.runMutation(api.reminders.recordReminderEvent, {
      appointmentId: payload.appointmentId,
      patientId: payload.patientId,
      therapistId: payload.therapistId,
      actorClerkUserId: payload.patientClerkUserId ?? "system",
      metadata: {
        kind: payload.kind,
        channels: { emailStatus, smsStatus, pushDelivery },
      },
    });
  },
});

export const recordReminderEvent = mutation({
  args: {
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    actorClerkUserId: v.string(),
    metadata: v.any(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("appointmentEvents", {
      appointmentId: args.appointmentId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "reminder_sent",
      metadata: JSON.stringify(args.metadata ?? {}),
      createdAt: Date.now(),
    });
  },
});

export const listFailuresForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (actor.role === "patient") return [];

    // Resolve therapistId: by explicit parameter or by actor's email mapping.
    let therapistId: Id<"therapists"> | null = args.therapistId ?? null;
    if (!therapistId && actor.email) {
      const t = await ctx.db
        .query("therapists")
        .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
        .unique();
      therapistId = t?._id ?? null;
    }
    if (!therapistId) return [];

    const now = Date.now();
    const dayStart = DateTime.fromMillis(now, { zone: "utc" })
      .startOf("day")
      .toMillis();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;

    const deliveries = await ctx.db
      .query("notificationDeliveries")
      .withIndex("by_therapist_status_scheduled", (q) =>
        q.eq("therapistId", therapistId!).eq("status", "failed"),
      )
      .filter((q) => q.gte(q.field("scheduledFor"), dayStart))
      .filter((q) => q.lt(q.field("scheduledFor"), dayEnd))
      .collect();

    return deliveries
      .sort((a, b) => b.scheduledFor - a.scheduledFor)
      .slice(0, 25);
  },
});

function detectIntent(text: string) {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return { intent: "unknown" as const };
  const yes = ["yes", "y", "confirm", "confirmed", "ok", "okay"];
  const no = ["no", "n", "cancel"];
  const res = ["reschedule", "move", "change", "different time", "new time"];
  if (yes.some((v) => t === v || t.startsWith(v + " ")))
    return { intent: "confirm" as const };
  if (no.some((v) => t === v || t.startsWith(v + " ")))
    return { intent: "cancel" as const };
  if (res.some((v) => t.includes(v))) return { intent: "reschedule" as const };
  return { intent: "unknown" as const };
}

export const handleInboundSms = mutation({
  args: {
    from: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const intent = detectIntent(args.body);

    // Find the patient by phone.
    const normalizedFrom = args.from.trim();
    const match = await ctx.db
      .query("userSettings")
      .withIndex("by_phone", (q) => q.eq("phone", normalizedFrom))
      .unique();
    if (!match) return { ok: true, status: "unknown_sender" as const };

    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", match.clerkUserId),
      )
      .unique();
    if (!patient) return { ok: true, status: "unknown_patient" as const };

    // Choose the nearest upcoming scheduled appointment.
    const now = Date.now();
    const horizon = now + 48 * 60 * 60 * 1000;
    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .filter((q) => q.gte(q.field("startsAt"), now - 2 * 60 * 60 * 1000))
      .filter((q) => q.lt(q.field("startsAt"), horizon))
      .order("asc")
      .collect();

    const appt = appts[0];
    if (!appt) {
      // Could be a response to re-engagement outreach.
      await ctx.runMutation(api.reengagement.recordInboundResponse, {
        clerkUserId: match.clerkUserId,
        fromPhone: normalizedFrom,
        body: args.body,
      });
      return { ok: true, status: "no_upcoming" as const };
    }

    if (intent.intent === "confirm") {
      await ctx.db.patch(appt._id, {
        patientConfirmedAt: now,
        patientConfirmationSource: "sms",
        updatedAt: now,
      });
      await ctx.db.insert("appointmentEvents", {
        appointmentId: appt._id,
        patientId: appt.patientId,
        therapistId: appt.therapistId,
        actorClerkUserId: match.clerkUserId,
        eventType: "patient_confirmed",
        note: args.body.slice(0, 500),
        createdAt: now,
      });
      return { ok: true, status: "confirmed" as const };
    }

    if (intent.intent === "cancel") {
      await ctx.runMutation(api.appointmentManagement.cancelByPatient, {
        actorClerkUserId: match.clerkUserId,
        targetPatientId: appt.patientId,
        appointmentId: appt._id,
        reason: "scheduling_conflict",
        note: `SMS reply: ${args.body}`.slice(0, 500),
      });
      return { ok: true, status: "cancelled" as const };
    }

    if (intent.intent === "reschedule") {
      await ctx.db.insert("appointmentEvents", {
        appointmentId: appt._id,
        patientId: appt.patientId,
        therapistId: appt.therapistId,
        actorClerkUserId: match.clerkUserId,
        eventType: "patient_requested_reschedule",
        note: args.body.slice(0, 500),
        createdAt: now,
      });
      return { ok: true, status: "reschedule_requested" as const };
    }

    return { ok: true, status: "ignored" as const };
  },
});
