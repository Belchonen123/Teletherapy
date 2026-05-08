import { currentUser } from "@clerk/nextjs/server";
import { ArrowLeft, CalendarCheck, Clock, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

function formatTimeRange(startMs: number, endMs: number) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${formatter.format(new Date(startMs))} - ${formatter.format(
    new Date(endMs),
  )}`;
}

export default async function StartUnscheduledSessionPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const appointments = await getConvexServerClient().query(
    api.appointments.getTodayForTherapist,
    {
      actorClerkUserId: user.id,
    },
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2">
              Staff action
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Start session
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Open a scheduled session for today, or move through scheduling
              and patient selection before starting unscheduled care.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Link>
          </Button>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="size-5" aria-hidden="true" />
                Today&apos;s sessions
              </CardTitle>
            </CardHeader>
            <CardContent>
              {appointments.length ? (
                <div className="space-y-3">
                  {appointments.map((appointment) => (
                    <div
                      key={appointment.appointmentId}
                      className="flex flex-col gap-3 rounded-md border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold">
                          {appointment.patientDisplayName}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatTimeRange(
                            appointment.scheduledStart,
                            appointment.scheduledEnd,
                          )}{" "}
                          - {appointment.modality.replaceAll("_", " ")} -{" "}
                          {appointment.status.replaceAll("_", " ")}
                        </p>
                      </div>
                      <Button asChild size="sm">
                        <Link href={`/staff/session/${appointment.appointmentId}`}>
                          <CalendarCheck className="size-4" aria-hidden="true" />
                          Open session
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
                  No appointments scheduled for today.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="size-5" aria-hidden="true" />
                Other session paths
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Button asChild variant="outline" className="justify-start">
                <Link href="/staff/patients">
                  <Users className="size-4" aria-hidden="true" />
                  Choose patient
                </Link>
              </Button>
              <Button asChild variant="outline" className="justify-start">
                <Link href="/staff/availability">
                  <CalendarCheck className="size-4" aria-hidden="true" />
                  Manage availability
                </Link>
              </Button>
              <Button asChild variant="outline" className="justify-start">
                <Link href="/staff/notes">
                  Continue documentation
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
