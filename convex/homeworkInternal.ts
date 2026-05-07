import { internalMutation } from "./_generated/server";
import { DateTime } from "luxon";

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

  if (startMin > endMin) {
    return curMin >= startMin || curMin < endMin;
  }
  return curMin >= startMin && curMin < endMin;
}

function makeWarmHomeworkReminder(args: {
  patientName: string;
  title: string;
  dueLabel?: string;
}) {
  if (args.dueLabel) {
    return `Hi ${args.patientName} — quick reminder to complete your homework: "${args.title}" (due ${args.dueLabel}). You can open it from your dashboard.`;
  }
  return `Hi ${args.patientName} — quick reminder to complete your homework: "${args.title}". You can open it from your dashboard.`;
}

export const sendDueHomeworkReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const horizon = now + 14 * 24 * 60 * 60 * 1000;

    // Scan incomplete assignments that have a due date within the next two weeks (or overdue).
    const assignments = await ctx.db
      .query("homeworkAssignments")
      .filter((q) => q.neq(q.field("status"), "completed"))
      .filter((q) =>
        q.or(
          q.eq(q.field("dueAt"), undefined),
          q.lte(q.field("dueAt"), horizon),
        ),
      )
      .order("desc")
      .take(200);

    let attempted = 0;
    for (const assignment of assignments) {
      const cadenceMs =
        Math.max(1, assignment.reminderCadenceDays) * 24 * 60 * 60 * 1000;
      const last = assignment.lastReminderSentAt ?? 0;
      if (now - last < cadenceMs) continue;

      const patient = await ctx.db.get(assignment.patientId);
      if (!patient) continue;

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

      const allowEmail = settings?.notificationEmail ?? true;
      const allowSms = settings?.notificationSms ?? true;
      const allowReminders = settings?.appointmentReminders ?? true;

      if (!allowReminders) continue;

      const snapshot = JSON.parse(assignment.templateSnapshotJson) as {
        title?: string;
      };
      const title = (
        assignment.customTitle ??
        snapshot.title ??
        "homework"
      ).slice(0, 120);
      const dueLabel = assignment.dueAt
        ? DateTime.fromMillis(assignment.dueAt, { zone: "utc" })
            .setZone(timezone)
            .toLocaleString(DateTime.DATE_MED)
        : undefined;

      const message = makeWarmHomeworkReminder({
        patientName: patient.displayName ?? "there",
        title,
        dueLabel,
      });

      let emailStatus: "sent" | "skipped" | "failed" = "skipped";
      let smsStatus: "sent" | "skipped" | "failed" = "skipped";
      let pushStatus: "sent" | "skipped" | "failed" = "skipped";
      let lastError: string | undefined;

      // Email
      if (allowEmail && patient.email && process.env.RESEND_API_KEY) {
        try {
          const { Resend } = await import("resend");
          const resend = new Resend(process.env.RESEND_API_KEY);
          await resend.emails.send({
            from:
              process.env.HOMEWORK_FROM_EMAIL ??
              "Teletherapy <homework@resend.dev>",
            to: patient.email,
            subject: "Homework reminder",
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
        zone: timezone,
        quietStart,
        quietEnd,
        whenUtcMs: now,
      });
      if (allowSms && patient.phone && !quiet) {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const token = process.env.TWILIO_AUTH_TOKEN;
        const from = process.env.TWILIO_PHONE_NUMBER;
        const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
        if (sid && token && (from || messagingServiceSid)) {
          try {
            const basic = toBasicAuth(sid, token);
            const params = new URLSearchParams();
            params.set("To", patient.phone);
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

      // Expo push (best-effort)
      if (process.env.EXPO_PUSH_ENABLED === "true" && settings?.expoPushToken) {
        try {
          const resp = await fetch("https://exp.host/--/api/v2/push/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: settings.expoPushToken,
              title: "Homework reminder",
              body: message,
              data: { assignmentId: assignment._id },
            }),
          });
          if (!resp.ok) throw new Error(`Expo push failed with ${resp.status}`);
          pushStatus = "sent";
        } catch (err) {
          pushStatus = "failed";
          lastError = err instanceof Error ? err.message : "Push failed";
        }
      }

      const scheduledFor = now;
      const deliveryBase = {
        assignmentId: assignment._id,
        patientId: assignment.patientId,
        therapistId: assignment.therapistId,
        scheduledFor,
      };

      await ctx.db.insert("homeworkReminderDeliveries", {
        ...deliveryBase,
        channel: "email",
        status:
          emailStatus === "sent"
            ? "sent"
            : emailStatus === "failed"
              ? "failed"
              : "skipped",
        sentAt: emailStatus === "sent" ? now : undefined,
        error: emailStatus === "failed" ? lastError : undefined,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.insert("homeworkReminderDeliveries", {
        ...deliveryBase,
        channel: "sms",
        status:
          smsStatus === "sent"
            ? "sent"
            : smsStatus === "failed"
              ? "failed"
              : "skipped",
        sentAt: smsStatus === "sent" ? now : undefined,
        error: smsStatus === "failed" ? lastError : undefined,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.insert("homeworkReminderDeliveries", {
        ...deliveryBase,
        channel: "push",
        status:
          pushStatus === "sent"
            ? "sent"
            : pushStatus === "failed"
              ? "failed"
              : "skipped",
        sentAt: pushStatus === "sent" ? now : undefined,
        error: pushStatus === "failed" ? lastError : undefined,
        createdAt: now,
        updatedAt: now,
      });

      await ctx.db.patch(assignment._id, {
        lastReminderSentAt: now,
        updatedAt: now,
      });

      // Audit (no PHI in metadata)
      await ctx.db.insert("auditEvents", {
        actorId: "system",
        action: "homework_reminder_sent",
        resourceType: "homeworkAssignment",
        resourceId: assignment._id,
        metadata: JSON.stringify({
          channels: { emailStatus, smsStatus, pushStatus },
        }),
        createdAt: now,
      });

      attempted += 1;
      if (attempted >= 50) break;
    }

    return { ok: true, attempted };
  },
});
