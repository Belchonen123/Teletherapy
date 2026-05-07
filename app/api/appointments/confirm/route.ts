import { auth, currentUser } from "@clerk/nextjs/server";
import { Resend } from "resend";
import { z } from "zod";
import twilio from "twilio";
import { randomUUID } from "crypto";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { decryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

const schema = z.object({
  appointmentId: z.string().min(1),
});

function buildIcs(args: {
  uid: string;
  startUtcMs: number;
  endUtcMs: number;
  summary: string;
  description: string;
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

  const dtStamp = toUtc(Date.now());
  const dtStart = toUtc(args.startUtcMs);
  const dtEnd = toUtc(args.endUtcMs);

  const esc = (value: string) =>
    value
      .replace(/\\\\/g, "\\\\\\\\")
      .replace(/\\n/g, "\\\\n")
      .replace(/,/g, "\\\\,")
      .replace(/;/g, "\\\\;");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Teletherapy//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${esc(args.uid)}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${esc(args.summary)}`,
    `DESCRIPTION:${esc(args.description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\\r\\n");
}

async function sendEmails(args: {
  appointment: {
    startsAt: number;
    endsAt: number;
    visitType: string;
    modality: string;
  };
  therapistEmail: string;
  therapistName: string;
  patientEmail: string;
  patientName: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { status: "skipped" as const };

  const resend = new Resend(apiKey);
  const fromEmail =
    process.env.APPOINTMENT_FROM_EMAIL ??
    "Teletherapy <appointments@resend.dev>";

  const uid = `teletherapy-${randomUUID()}`;
  const ics = buildIcs({
    uid,
    startUtcMs: args.appointment.startsAt,
    endUtcMs: args.appointment.endsAt,
    summary: "Teletherapy session",
    description: `Visit type: ${args.appointment.visitType}. Modality: ${args.appointment.modality}.`,
  });

  const attachment = {
    filename: "appointment.ics",
    content: Buffer.from(ics, "utf8").toString("base64"),
  };

  const subject = "Appointment confirmation";
  const html = `
    <h2>Your appointment is confirmed</h2>
    <p><strong>Visit type:</strong> ${args.appointment.visitType}</p>
    <p><strong>Modality:</strong> ${args.appointment.modality}</p>
    <p><strong>Therapist:</strong> ${args.therapistName}</p>
  `;

  type SendArgs = Parameters<typeof resend.emails.send>[0];
  const patientMessage: SendArgs = {
    from: fromEmail,
    to: args.patientEmail,
    subject,
    html,
    attachments: [attachment],
  };

  await resend.emails.send(patientMessage);

  const therapistMessage: SendArgs = {
    from: fromEmail,
    to: args.therapistEmail,
    subject,
    html: `
      <h2>New appointment booked</h2>
      <p><strong>Patient:</strong> ${args.patientName}</p>
      <p><strong>Visit type:</strong> ${args.appointment.visitType}</p>
      <p><strong>Modality:</strong> ${args.appointment.modality}</p>
    `,
    attachments: [attachment],
  };

  await resend.emails.send(therapistMessage);

  return { status: "sent" as const };
}

async function sendSms(args: { toPhone?: string; body: string }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const from = process.env.TWILIO_PHONE_NUMBER;

  if (!accountSid || !authToken || (!messagingServiceSid && !from)) {
    return { status: "skipped" as const };
  }

  if (!args.toPhone) {
    return { status: "skipped" as const };
  }

  const client = twilio(accountSid, authToken);
  await client.messages.create({
    to: args.toPhone,
    ...(messagingServiceSid ? { messagingServiceSid } : { from }),
    body: args.body,
  });

  return { status: "sent" as const };
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid input" }, { status: 400 });
  }

  const user = await currentUser();
  const patientEmail = user?.primaryEmailAddress?.emailAddress;
  const patientName = user?.firstName ?? patientEmail ?? "Patient";
  if (!patientEmail) {
    return Response.json({ error: "Missing email" }, { status: 400 });
  }

  const convex = getConvexServerClient();

  const activePatientId = await getActivePatientIdFromCookies();
  const patientCtx = await convex.query(api.patients.getPatientByContext, {
    actorClerkUserId: userId,
    activePatientId,
  });
  const patient = patientCtx?.patient as Record<string, unknown> | undefined;
  const encryptedPhone =
    patient && typeof patient.encryptedPhone === "string"
      ? patient.encryptedPhone
      : undefined;
  const patientPhone = decryptField(encryptedPhone) ?? undefined;

  const appointment = await convex.query(
    api.patientAppointments.getByIdForActor,
    {
      actorClerkUserId: userId,
      appointmentId: parsed.data.appointmentId as Id<"appointments">,
    },
  );

  if (!appointment) {
    return Response.json({ error: "Appointment not found" }, { status: 404 });
  }

  const therapist = await convex.query(api.therapists.getPublicProfile, {
    therapistId: appointment.therapistId,
  });
  const therapistContact = await convex.query(
    api.therapists.getContactForBooking,
    {
      therapistId: appointment.therapistId,
    },
  );
  const therapistEmail = therapistContact?.email ?? undefined;
  const therapistName =
    therapist?.displayName ?? therapistContact?.displayName ?? "Therapist";

  const emailResult = therapistEmail
    ? await sendEmails({
        appointment: {
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
          visitType: appointment.visitType,
          modality: appointment.modality,
        },
        therapistEmail,
        therapistName,
        patientEmail,
        patientName,
      })
    : { status: "skipped" as const };

  const smsResult = await sendSms({
    toPhone: patientPhone,
    body: `Your teletherapy appointment is confirmed. Visit type: ${appointment.visitType}.`,
  });

  return Response.json({
    ok: true,
    email: emailResult.status,
    sms: smsResult.status,
  });
}
