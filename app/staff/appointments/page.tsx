import Link from "next/link";

import { currentUser } from "@clerk/nextjs/server";
import { CalendarClock, Edit3, FileText, UserRound, Video } from "lucide-react";
import { redirect } from "next/navigation";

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
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole, normalizeRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

function formatRange(startsAt: number, endsAt: number) {
  const date = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(startsAt));
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  return `${date} · ${time.format(new Date(startsAt))} - ${time.format(
    new Date(endsAt),
  )}`;
}

export default async function StaffAppointmentsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role =
    (await getCurrentRole()) ?? normalizeRole(user.publicMetadata.role);
  if (!isStaffRole(role)) redirect("/account");

  const appointments = await getConvexServerClient().query(
    api.staffAppointments.listForStaff,
    {
      actorClerkUserId: user.id,
      limit: 60,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Therapist
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Visits</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              See upcoming appointments, open the patient chart, edit visit
              details, and join telehealth sessions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/availability">
                <CalendarClock className="mr-2 size-4" aria-hidden="true" />
                Availability
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Today</Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Upcoming and recent visits</CardTitle>
            <CardDescription>
              This list includes yesterday through the next 14 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {appointments.length ? (
              appointments.map((appointment) => {
                const isTelehealth = appointment.modality === "telehealth";
                return (
                  <div
                    key={String(appointment._id)}
                    className="rounded-md border border-border p-4"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">
                            {appointment.patientDisplayName}
                          </p>
                          <Badge variant="secondary">
                            {appointment.status}
                          </Badge>
                          <Badge variant="outline">
                            {appointment.visitType}
                          </Badge>
                          <Badge variant="outline">
                            {appointment.modality.replace("_", " ")}
                          </Badge>
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">
                          {formatRange(
                            appointment.startsAt,
                            appointment.endsAt,
                          )}
                        </p>
                        {appointment.authorizationNumber ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Auth {appointment.authorizationNumber}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {isTelehealth ? (
                          <Button asChild>
                            <Link
                              href={`/staff/session/${String(appointment._id)}`}
                            >
                              <Video
                                className="mr-2 size-4"
                                aria-hidden="true"
                              />
                              Join visit
                            </Link>
                          </Button>
                        ) : null}
                        <Button asChild variant="outline">
                          <Link
                            href={`/staff/patients/${String(
                              appointment.patientId,
                            )}`}
                          >
                            <UserRound
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Chart
                          </Link>
                        </Button>
                        <Button asChild variant="outline">
                          <Link
                            href={`/staff/appointments/${String(
                              appointment._id,
                            )}/edit`}
                          >
                            <Edit3
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Edit
                          </Link>
                        </Button>
                        <Button asChild variant="outline">
                          <Link href="/staff/notes">
                            <FileText
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Notes
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                No visits found for this therapist in the current window.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
