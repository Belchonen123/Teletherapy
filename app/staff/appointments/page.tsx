import Link from "next/link";

import { currentUser } from "@clerk/nextjs/server";
import {
  CalendarClock,
  CalendarDays,
  Edit3,
  FileText,
  ReceiptText,
  Search,
  UserRound,
  Video,
} from "lucide-react";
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

const dayMs = 24 * 60 * 60 * 1000;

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

  return `${date} - ${time.format(new Date(startsAt))} to ${time.format(
    new Date(endsAt),
  )}`;
}

function isoDate(value: number) {
  return new Date(value).toISOString().slice(0, 10);
}

function startOfDateIso(value: string) {
  const parsed = Date.parse(`${value}T00:00:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

function endOfDateIso(value: string) {
  const parsed = Date.parse(`${value}T00:00:00`);
  return Number.isFinite(parsed) ? parsed + dayMs : null;
}

function dateRangeLabel(from: number, to: number) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${fmt.format(new Date(from))} - ${fmt.format(new Date(to - 1))}`;
}

export default async function StaffAppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role =
    (await getCurrentRole()) ?? normalizeRole(user.publicMetadata.role);
  if (!isStaffRole(role)) redirect("/account");

  const params = await searchParams;
  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);
  const today = todayDate.getTime();
  const defaultFrom = today - 30 * dayMs;
  const defaultTo = today + 14 * dayMs;
  const parsedFrom = params.from ? startOfDateIso(params.from) : null;
  const parsedTo = params.to ? endOfDateIso(params.to) : null;
  const rangeFrom = parsedFrom ?? defaultFrom;
  const rangeTo = parsedTo ?? defaultTo;
  const fromIso = isoDate(rangeFrom);
  const toIso = isoDate(rangeTo - 1);

  const appointments = await getConvexServerClient().query(
    api.staffAppointments.listForStaff,
    {
      actorClerkUserId: user.id,
      from: rangeFrom,
      to: rangeTo,
      limit: 200,
    },
  );
  const pastCount = appointments.filter((a) => a.endsAt < Date.now()).length;
  const upcomingCount = appointments.length - pastCount;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Therapist
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Schedule</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Review past and upcoming appointments, open the patient chart,
              edit visit details, bill visits, and join telehealth sessions.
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
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <CardTitle>Therapist schedule</CardTitle>
                <CardDescription>
                  Showing {dateRangeLabel(rangeFrom, rangeTo)}. Past visits:{" "}
                  {pastCount}. Upcoming/current: {upcomingCount}.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/staff/schedule?from=${isoDate(
                      today - 30 * dayMs,
                    )}&to=${isoDate(today - dayMs)}`}
                  >
                    Past 30 days
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/staff/schedule?from=${isoDate(today)}&to=${isoDate(
                      today,
                    )}`}
                  >
                    Today
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/staff/schedule?from=${isoDate(today)}&to=${isoDate(
                      today + 14 * dayMs,
                    )}`}
                  >
                    Next 14 days
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/staff/schedule">Default</Link>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              action="/staff/schedule"
              className="grid gap-3 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-[1fr_1fr_auto]"
            >
              <label className="grid gap-1 text-sm">
                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <CalendarDays className="size-3" aria-hidden="true" />
                  From
                </span>
                <input
                  name="from"
                  type="date"
                  defaultValue={fromIso}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <CalendarDays className="size-3" aria-hidden="true" />
                  To
                </span>
                <input
                  name="to"
                  type="date"
                  defaultValue={toIso}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                />
              </label>
              <Button type="submit" className="self-end">
                <Search className="mr-2 size-4" aria-hidden="true" />
                Filter
              </Button>
            </form>

            <div className="space-y-3">
              {appointments.length ? (
                appointments.map((appointment) => {
                  const isTelehealth = appointment.modality === "telehealth";
                  const isPast = appointment.endsAt < Date.now();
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
                            <Badge variant={isPast ? "outline" : "secondary"}>
                              {isPast ? "past" : "upcoming"}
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
                                href={`/staff/session/${String(
                                  appointment._id,
                                )}`}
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
                              href={`/staff/billing/patients/${String(
                                appointment.patientId,
                              )}?appointmentId=${String(appointment._id)}`}
                            >
                              <ReceiptText
                                className="mr-2 size-4"
                                aria-hidden="true"
                              />
                              Bill visit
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
                  No scheduled visits found for this therapist in this date
                  range.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
