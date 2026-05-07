import Link from "next/link";

import { CalendarDays, CircleX, Repeat, Video } from "lucide-react";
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
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  cancelOccurrenceAction,
  cancelSeriesAction,
} from "@/app/actions/series";

export default async function PatientAppointmentsPage() {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const activePatientId = await getActivePatientIdFromCookies();
  const convex = getConvexServerClient();
  const data = await convex.query(api.series.listUpcomingForActor, {
    actorClerkUserId: userId,
    targetPatientId: activePatientId,
    horizonDays: 90,
  });

  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone ?? "America/New_York";
  const seriesById = new Map(data.series.map((s) => [s.seriesId, s]));

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <CalendarDays className="size-4" aria-hidden="true" />
              Appointments
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Upcoming sessions
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Individual appointments and recurring series are editable per
              occurrence.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/account">Back to home</Link>
          </Button>
        </div>

        {data.appointments.length ? (
          <div className="grid gap-4">
            {data.appointments.map((appt) => {
              const start = DateTime.fromMillis(appt.startsAt, {
                zone: "utc",
              }).setZone(timezone);
              const end = DateTime.fromMillis(appt.endsAt, {
                zone: "utc",
              }).setZone(timezone);
              const series = appt.seriesId
                ? seriesById.get(appt.seriesId)
                : null;
              return (
                <Card key={String(appt.appointmentId)}>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                      <span>{appt.therapistDisplayName}</span>
                      {appt.seriesId ? (
                        <Badge variant="secondary">Series</Badge>
                      ) : (
                        <Badge variant="outline">Single</Badge>
                      )}
                    </CardTitle>
                    <CardDescription>
                      {start.toFormat("ccc, LLL d")} ·{" "}
                      {start.toFormat("h:mm a")} - {end.toFormat("h:mm a")} ·{" "}
                      {appt.visitType} · {appt.modality}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-sm text-muted-foreground">
                      {appt.seriesId && series ? (
                        <p className="inline-flex items-center gap-2">
                          <Repeat className="size-4" aria-hidden="true" />
                          {series.weeks} weeks · {series.timeLocal} · Holiday
                          policy {series.holidayPolicy}
                        </p>
                      ) : (
                        <p>Appointment ID {String(appt.appointmentId)}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm">
                        <Link href={`/patient/session/${appt.appointmentId}`}>
                          <Video className="mr-2 size-4" aria-hidden="true" />
                          Join
                        </Link>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href={`/patient/appointments/${appt.appointmentId}/manage`}
                        >
                          Manage
                        </Link>
                      </Button>
                      <form action={cancelOccurrenceAction}>
                        <input
                          type="hidden"
                          name="appointmentId"
                          value={String(appt.appointmentId)}
                        />
                        {appt.seriesId ? (
                          <input
                            type="hidden"
                            name="seriesId"
                            value={appt.seriesId}
                          />
                        ) : null}
                        <Button type="submit" size="sm" variant="outline">
                          <CircleX className="mr-2 size-4" aria-hidden="true" />
                          Cancel this
                        </Button>
                      </form>
                      {appt.seriesId ? (
                        <form action={cancelSeriesAction}>
                          <input
                            type="hidden"
                            name="seriesId"
                            value={appt.seriesId}
                          />
                          <Button type="submit" size="sm" variant="destructive">
                            Cancel series
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No upcoming appointments</CardTitle>
              <CardDescription>Book a time to get started.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/patient/matches">Find a therapist</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
