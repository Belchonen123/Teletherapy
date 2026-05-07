import Link from "next/link";

import { ArrowLeft, CalendarClock, CircleX } from "lucide-react";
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
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { PatientRescheduleClient } from "@/components/booking/patient-reschedule-client";

export default async function ManageAppointmentPage({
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

  const [appointment, policy] = await Promise.all([
    convex.query(api.patientAppointments.getByIdForActor, {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
    }),
    convex.query(api.policies.getDefault, {}),
  ]);

  if (!appointment) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Appointment not found.
      </main>
    );
  }

  const tz = appointment.patientTimezone ?? "America/New_York";
  const start = DateTime.fromMillis(appointment.startsAt, {
    zone: "utc",
  }).setZone(tz);
  const hoursUntil = Math.round(
    (appointment.startsAt - Date.now()) / (60 * 60 * 1000),
  );
  const lateCancel = hoursUntil < policy.cancelNoticeHours;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-6">
        <Button asChild variant="outline" className="w-fit">
          <Link href="/patient/appointments">
            <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
            Back to appointments
          </Link>
        </Button>

        <div>
          <Badge variant="secondary" className="mb-3">
            Manage appointment
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Reschedule or cancel
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Policy default is {policy.cancelNoticeHours} hour notice. Times
            shown in {tz}.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Current appointment</CardTitle>
            <CardDescription>
              {appointment.therapistDisplayName} · {appointment.visitType} ·{" "}
              {appointment.modality}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            <p className="inline-flex items-center gap-2">
              <CalendarClock className="size-4" aria-hidden="true" />
              {start.toFormat("cccc, LLL d")} · {start.toFormat("h:mm a")}
            </p>
            {lateCancel ? (
              <p className="mt-2 text-sm text-destructive">
                This is within {policy.cancelNoticeHours} hours, so it will be
                recorded as a late cancel unless your therapist overrides it.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <PatientRescheduleClient
          appointmentId={appointment._id}
          therapistId={appointment.therapistId}
          clerkUserId={userId}
          targetPatientId={(await getActivePatientIdFromCookies()) ?? undefined}
          patientTimezone={tz}
          visitType={appointment.visitType}
          modality={appointment.modality}
          durationMinutes={appointment.durationMinutes ?? 45}
        />

        <Card>
          <CardHeader>
            <CardTitle>Cancel appointment</CardTitle>
            <CardDescription>
              Optional reason helps us improve scheduling.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action="/api/appointments/cancel"
              method="post"
              className="space-y-3"
            >
              <input
                type="hidden"
                name="appointmentId"
                value={String(appointment._id)}
              />
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Reason (optional)</span>
                <select
                  name="reason"
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Choose one</option>
                  <option value="feeling_better">Feeling better</option>
                  <option value="scheduling_conflict">
                    Scheduling conflict
                  </option>
                  <option value="too_expensive">Too expensive</option>
                  <option value="not_a_fit">
                    Did not connect with therapist
                  </option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Note (optional)</span>
                <textarea
                  name="note"
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="Optional note"
                />
              </label>
              <Button type="submit" variant="destructive">
                <CircleX className="mr-2 size-4" aria-hidden="true" />
                Cancel this appointment
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
