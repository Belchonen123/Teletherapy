import Link from "next/link";

import { CalendarCheck, Clock, Phone, ShieldCheck } from "lucide-react";
import { DateTime } from "luxon";
import { auth } from "@clerk/nextjs/server";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export default async function BookingConfirmedPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { appointmentId } = await params;
  const convex = getConvexServerClient();

  const appointment = await convex.query(
    api.patientAppointments.getByIdForActor,
    {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
    },
  );

  if (!appointment) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Appointment not found.
      </main>
    );
  }

  const timezone = appointment.patientTimezone ?? "America/New_York";
  const start = DateTime.fromMillis(appointment.startsAt, {
    zone: "utc",
  }).setZone(timezone);
  const end = DateTime.fromMillis(appointment.endsAt, { zone: "utc" }).setZone(
    timezone,
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div>
          <Badge
            variant="secondary"
            className="mb-3 inline-flex items-center gap-2"
          >
            <CalendarCheck className="size-4" aria-hidden="true" />
            Booking confirmed
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            You are all set.
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            A confirmation message is on the way. Times are shown in {timezone}.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Appointment details</CardTitle>
            <CardDescription>
              {appointment.therapistDisplayName} | {appointment.visitType} |{" "}
              {appointment.modality}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p className="inline-flex items-center gap-2">
              <Clock className="size-4" aria-hidden="true" />
              {start.toFormat("cccc, LLL d")} | {start.toFormat("h:mm a")} -{" "}
              {end.toFormat("h:mm a")}
            </p>
            <p>
              Copay estimate:{" "}
              <span className="font-medium text-foreground">
                {appointment.copayCents !== undefined
                  ? `$${(appointment.copayCents / 100).toFixed(2)}`
                  : "Not available yet"}
              </span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What to expect at your first session</CardTitle>
            <CardDescription>
              Short, practical guidance to reduce no-shows.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Plan to join from a private space, a few minutes early. If you are
              using telehealth, check that your camera and microphone work.
            </p>
            <p>
              Your therapist may review goals, history, and what you want to
              change. It is okay to start small and take breaks.
            </p>
            <p className="inline-flex items-center gap-2">
              <ShieldCheck className="size-4" aria-hidden="true" />
              This platform handles protected health information (PHI). Keep
              notifications private and avoid using shared devices when
              possible.
            </p>
          </CardContent>
        </Card>

        <div className="grid gap-3 sm:grid-cols-2">
          <Button asChild variant="outline">
            <Link href="/account">Back to home</Link>
          </Button>
          <Button asChild>
            <Link
              href={`/patient/appointments/${appointment._id}/running-late`}
            >
              <Phone className="mr-2 size-4" aria-hidden="true" />
              Running late
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
