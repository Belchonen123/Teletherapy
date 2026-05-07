import { auth, currentUser } from "@clerk/nextjs/server";
import { Resend } from "resend";
import { randomUUID } from "crypto";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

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
  const esc = (value: string) =>
    value
      .replace(/\\\\/g, "\\\\\\\\")
      .replace(/\\n/g, "\\\\n")
      .replace(/,/g, "\\\\,")
      .replace(/;/g, "\\\\;");

  const dtStamp = toUtc(Date.now());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Teletherapy//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${esc(args.uid)}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${toUtc(args.startUtcMs)}`,
    `DTEND:${toUtc(args.endUtcMs)}`,
    `SUMMARY:${esc(args.summary)}`,
    `DESCRIPTION:${esc(args.description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\\r\\n");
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
  const appt = await convex.query(api.patientAppointments.getByIdForActor, {
    actorClerkUserId: userId,
    appointmentId: parsed.data.appointmentId as Id<"appointments">,
  });
  if (!appt) return Response.json({ error: "Not found" }, { status: 404 });

  const therapistContact = await convex.query(
    api.therapists.getContactForBooking,
    {
      therapistId: appt.therapistId,
    },
  );
  const therapistEmail = therapistContact?.email ?? undefined;
  const therapistName = therapistContact?.displayName ?? "Therapist";

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return Response.json({ ok: true, status: "skipped" });

  const resend = new Resend(resendKey);
  const fromEmail =
    process.env.APPOINTMENT_FROM_EMAIL ??
    "Teletherapy <appointments@resend.dev>";
  const uid = `teletherapy-${randomUUID()}`;
  const ics = buildIcs({
    uid,
    startUtcMs: appt.startsAt,
    endUtcMs: appt.endsAt,
    summary: "Teletherapy session (updated)",
    description: `Updated appointment: ${appt.visitType} / ${appt.modality}`,
  });

  const attachment = {
    filename: "appointment-updated.ics",
    content: Buffer.from(ics, "utf8").toString("base64"),
  };

  type SendArgs = Parameters<typeof resend.emails.send>[0];
  const subject = "Appointment rescheduled";

  const patientMessage: SendArgs = {
    from: fromEmail,
    to: patientEmail,
    subject,
    html: `<h2>Your appointment was rescheduled</h2><p>Therapist: ${therapistName}</p>`,
    attachments: [attachment],
  };
  await resend.emails.send(patientMessage);

  if (therapistEmail) {
    const therapistMessage: SendArgs = {
      from: fromEmail,
      to: therapistEmail,
      subject,
      html: `<h2>Appointment rescheduled</h2><p>Patient: ${patientName}</p>`,
      attachments: [attachment],
    };
    await resend.emails.send(therapistMessage);
  }

  return Response.json({ ok: true, status: "sent" });
}
