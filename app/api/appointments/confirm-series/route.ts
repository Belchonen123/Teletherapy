import { auth, currentUser } from "@clerk/nextjs/server";
import { Resend } from "resend";
import twilio from "twilio";
import { randomUUID } from "crypto";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  seriesId: z.string().min(1),
});

type SeriesAppointmentSummary = {
  status: string;
  startsAt: number;
  endsAt: number;
};

function buildSeriesIcs(args: {
  uidPrefix: string;
  events: Array<{
    startUtcMs: number;
    endUtcMs: number;
    summary: string;
    description: string;
  }>;
}) {
  const toUtc = (ms: number) => {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, "0");
    return (
      d.getUTCFullYear().toString() +
      pad(d.getUTCMonth() + 1) +
      pad(d.getUTCDate()) +
      "T" +
      pad(d.getUTCHours()) +
      pad(d.getUTCMinutes()) +
      pad(d.getUTCSeconds()) +
      "Z"
    );
  };

  const esc = (value: string) =>
    value
      .replace(/\\\\/g, "\\\\\\\\")
      .replace(/\\n/g, "\\\\n")
      .replace(/,/g, "\\\\,")
      .replace(/;/g, "\\\\;");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Teletherapy//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
  ];

  const dtStamp = toUtc(Date.now());
  args.events.forEach((evt, idx) => {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${esc(`${args.uidPrefix}-${idx}`)}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART:${toUtc(evt.startUtcMs)}`);
    lines.push(`DTEND:${toUtc(evt.endUtcMs)}`);
    lines.push(`SUMMARY:${esc(evt.summary)}`);
    lines.push(`DESCRIPTION:${esc(evt.description)}`);
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.join("\\r\\n");
}

async function sendSms(toPhone: string | undefined, body: string) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const from = process.env.TWILIO_PHONE_NUMBER;

  if (!accountSid || !authToken || (!messagingServiceSid && !from))
    return { status: "skipped" as const };
  if (!toPhone) return { status: "skipped" as const };

  const client = twilio(accountSid, authToken);
  await client.messages.create({
    to: toPhone,
    ...(messagingServiceSid ? { messagingServiceSid } : { from }),
    body,
  });

  return { status: "sent" as const };
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: "Invalid input" }, { status: 400 });

  const user = await currentUser();
  const patientEmail = user?.primaryEmailAddress?.emailAddress;
  const patientName = user?.firstName ?? patientEmail ?? "Patient";
  if (!patientEmail)
    return Response.json({ error: "Missing email" }, { status: 400 });

  const convex = getConvexServerClient();
  const summary = await convex.query(api.series.getSeriesSummaryForActor, {
    actorClerkUserId: userId,
    seriesId: parsed.data.seriesId,
  });

  if (!summary)
    return Response.json({ error: "Series not found" }, { status: 404 });

  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.APPOINTMENT_FROM_EMAIL ??
    "Teletherapy <appointments@resend.dev>";

  const subject = `Recurring appointments confirmed (${summary.appointments.length} sessions)`;
  const appointments = summary.appointments as SeriesAppointmentSummary[];
  const dateList = appointments
    .filter((a) => a.status === "scheduled")
    .map((a) => new Date(a.startsAt).toUTCString())
    .slice(0, 20)
    .join("<br/>");

  const html = `
    <h2>Your recurring appointments are confirmed</h2>
    <p><strong>Therapist:</strong> ${summary.therapistDisplayName}</p>
    <p><strong>Visit type:</strong> ${summary.visitType}</p>
    <p><strong>Modality:</strong> ${summary.modality}</p>
    <p><strong>Upcoming dates:</strong><br/>${dateList}${summary.appointments.length > 20 ? "<br/>..." : ""}</p>
  `;

  const ics = buildSeriesIcs({
    uidPrefix: `teletherapy-${randomUUID()}`,
    events: appointments
      .filter((a) => a.status === "scheduled")
      .map((a) => ({
        startUtcMs: a.startsAt,
        endUtcMs: a.endsAt,
        summary: "Teletherapy session",
        description: `Recurring session (${summary.visitType}, ${summary.modality}).`,
      })),
  });

  const attachment = {
    filename: "recurring-appointments.ics",
    content: Buffer.from(ics, "utf8").toString("base64"),
  };

  let emailStatus: "sent" | "skipped" | "failed" = "skipped";
  if (resendKey) {
    const resend = new Resend(resendKey);
    type SendArgs = Parameters<typeof resend.emails.send>[0];
    const patientMessage: SendArgs = {
      from: fromEmail,
      to: patientEmail,
      subject,
      html,
      attachments: [attachment],
    };
    await resend.emails.send(patientMessage);

    if (summary.therapistEmail) {
      const therapistMessage: SendArgs = {
        from: fromEmail,
        to: summary.therapistEmail,
        subject,
        html: `
          <h2>Recurring series booked</h2>
          <p><strong>Patient:</strong> ${patientName}</p>
          <p><strong>Series:</strong> ${summary.appointments.length} sessions</p>
        `,
        attachments: [attachment],
      };
      await resend.emails.send(therapistMessage);
    }
    emailStatus = "sent";
  }

  // SMS: short summary.
  const smsResult = await sendSms(
    undefined,
    `Recurring series confirmed with ${summary.therapistDisplayName}.`,
  );
  void smsResult;

  return Response.json({ ok: true, email: emailStatus });
}
