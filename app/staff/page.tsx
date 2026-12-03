import { currentUser } from "@clerk/nextjs/server";
import {
  CalendarCheck,
  ClipboardList,
  HeartPulse,
  MessageSquareText,
  NotebookPen,
  ShieldAlert,
  Settings,
  Users,
  Star,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { recordClinicalContact } from "@/app/actions/clinical-alerts";
import { DailyScheduleClient } from "@/app/staff/daily-schedule-client";
import { DevRoleSwitcher } from "@/components/dev-role-switcher";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { isStaffRole, normalizeRole } from "@/lib/auth/roles";

function formatTimeRange(startMs: number, endMs: number) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${formatter.format(new Date(startMs))} - ${formatter.format(
    new Date(endMs),
  )}`;
}

function shortPatientName(displayName: string) {
  const trimmed = displayName.trim();
  if (!trimmed) {
    return "Patient";
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return parts[0];
  }

  const first = parts[0];
  const lastInitial = parts[parts.length - 1]?.slice(0, 1) ?? "";
  return lastInitial ? `${first} ${lastInitial}.` : first;
}

export default async function StaffPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/staff/sign-in");
  }

  const role =
    (await getCurrentRole()) ?? normalizeRole(user.publicMetadata.role);
  const devRole = await getDevRoleOverride();

  if (!isStaffRole(role)) {
    redirect("/account");
  }

  // Billing staff homepage: admins land in A/R by default.
  if (role === "admin") {
    redirect("/staff/billing/ar");
  }

  const convex = getConvexServerClient();
  const [
    openAlerts,
    todayAppointments,
    upcomingAppointments,
    panelPatients,
    pendingNotes,
    reminderFailures,
    schedule,
  ] = await Promise.all([
    convex.query(api.screenings.openClinicalAlerts),
    convex.query(api.appointments.getTodayForTherapist, {
      actorClerkUserId: user.id,
    }),
    convex.query(api.appointments.getUpcomingForTherapist, {
      actorClerkUserId: user.id,
      daysAhead: 14,
      includeToday: false,
    }),
    convex.query(api.therapistPatients.getPanelForTherapist, {
      actorClerkUserId: user.id,
      limit: 10,
    }),
    convex.query(api.notes.getPendingForTherapist, {
      actorClerkUserId: user.id,
    }),
    convex.query(api.reminders.listFailuresForTherapist, {
      actorClerkUserId: user.id,
    }),
    convex.query(api.staffSchedule.getDayForTherapist, {
      actorClerkUserId: user.id,
    }),
  ]);

  const crisisAlerts =
    role === "supervisor"
      ? await convex.query(api.crisis.listOpenAlerts, {
          actorClerkUserId: user.id,
          limit: 5,
        })
      : [];

  if (schedule) {
    const feedback = await convex.query(api.feedback.therapistAggregate, {
      actorClerkUserId: user.id,
      therapistId: schedule.therapistId,
      lookbackDays: 30,
    });
    return (
      <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
        <div className="mx-auto mb-4 max-w-7xl">
          {crisisAlerts.length ? (
            <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-destructive">
                  {crisisAlerts.length} active crisis alert
                  {crisisAlerts.length === 1 ? "" : "s"}
                </p>
                <Button asChild size="sm" variant="outline">
                  <Link href="/staff/alerts">Review alerts</Link>
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Alerts include PHI. Follow policy for documentation and
                follow-up.
              </p>
            </div>
          ) : null}
          <div className="rounded-md border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">
                  Patient feedback (30 days)
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {feedback.avgRating ? feedback.avgRating.toFixed(1) : "—"} / 5
                  · Response rate {Math.round(feedback.responseRate * 100)}%
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Heard:{" "}
                  {feedback.heardRate === null
                    ? "—"
                    : `${Math.round(feedback.heardRate * 100)}%`}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Star className="size-4" aria-hidden="true" />
                <span>
                  {feedback.responded} responses / {feedback.sent} sent
                </span>
              </div>
            </div>
          </div>
        </div>
        <div id="visits">
          <DailyScheduleClient
            clerkUserId={user.id}
            initial={schedule}
            crisisPatientIds={openAlerts.map((a) => String(a.patientId))}
          />
        </div>
        <section className="mx-auto mt-6 max-w-7xl">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming visits (next 14 days)</CardTitle>
            </CardHeader>
            <CardContent>
              {upcomingAppointments.length ? (
                <div className="space-y-2">
                  {upcomingAppointments.map((appt) => (
                    <div
                      key={appt.appointmentId}
                      className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-semibold">
                          {new Date(appt.scheduledStart).toLocaleString([], {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {shortPatientName(appt.patientDisplayName)} ·{" "}
                          {appt.modality === "in_person"
                            ? "In-person"
                            : "Telehealth"}{" "}
                          · {appt.visitType.replaceAll("_", " ")} ·{" "}
                          {appt.status.replaceAll("_", " ")}
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/session/${appt.appointmentId}`}>
                          Open session
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No appointments in the next 14 days.
                </p>
              )}
            </CardContent>
          </Card>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 py-5 sm:px-8 lg:px-10">
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <HeartPulse className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">Teletherapy App</p>
              <p className="text-xs text-muted-foreground">
                Staff workspace for schedule, notes, and supervision workflows
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href="/settings">
                <Settings className="size-4" aria-hidden="true" />
                Settings
              </Link>
            </Button>
          </div>
        </header>

        {crisisAlerts.length ? (
          <div className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-destructive">
                {crisisAlerts.length} active crisis alert
                {crisisAlerts.length === 1 ? "" : "s"}
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/alerts">Review alerts</Link>
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Alerts include PHI. Follow policy for documentation and follow-up.
            </p>
          </div>
        ) : null}

        <div className="grid flex-1 gap-6 py-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="order-2 space-y-4 lg:order-1">
            <Card>
              <CardHeader>
                <Badge variant="secondary" className="w-fit capitalize">
                  {role}
                </Badge>
                <CardTitle>Staff workspace</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button className="w-full justify-start" asChild>
                  <Link href="/staff">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    Today
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff#visits">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    My visits
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/therapists/profile">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    My profile
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/therapists">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    Therapist directory
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/availability">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    My availability
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/matching">
                    <Users className="size-4" aria-hidden="true" />
                    Matching overrides
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/capacity">
                    <ClipboardList className="size-4" aria-hidden="true" />
                    Capacity view
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/series-proposals">
                    <ClipboardList className="size-4" aria-hidden="true" />
                    Propose recurring
                  </Link>
                </Button>
                {role === "supervisor" ? (
                  <Button
                    className="w-full justify-start"
                    variant="outline"
                    asChild
                  >
                    <Link href="/staff/supervision">
                      <ClipboardList className="size-4" aria-hidden="true" />
                      Supervision queue
                    </Link>
                  </Button>
                ) : null}
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/clara">
                    <ClipboardList className="size-4" aria-hidden="true" />
                    Clara billing worker
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/dina">
                    <ClipboardList className="size-4" aria-hidden="true" />
                    Dina denial worker
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/staff/ai-workforce">
                    <ShieldAlert className="size-4" aria-hidden="true" />
                    AI Workforce Ledger
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/account">Patient view</Link>
                </Button>
              </CardContent>
            </Card>

            <DevRoleSwitcher currentRole={devRole} />

            {reminderFailures.length > 0 ? (
              <Alert variant="destructive">
                <ShieldAlert className="size-4" aria-hidden="true" />
                <AlertTitle>Reminder delivery issues</AlertTitle>
                <AlertDescription>
                  {reminderFailures.length} reminder(s) failed to send today.
                </AlertDescription>
              </Alert>
            ) : null}
          </aside>

          <div className="order-1 space-y-6 lg:order-2">
            <Card id="visits">
              <CardHeader>
                <CardTitle>Today&apos;s schedule</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {todayAppointments.length ? (
                  <div className="space-y-2">
                    {todayAppointments.map((appointment) => (
                      <div
                        key={appointment.appointmentId}
                        className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1">
                          <p className="text-sm font-semibold">
                            {formatTimeRange(
                              appointment.scheduledStart,
                              appointment.scheduledEnd,
                            )}
                          </p>
                          {appointment.noShowRisk === "high" ? (
                            <p className="text-xs text-destructive">
                              High no-show risk
                              {typeof appointment.noShowProbability ===
                              "number"
                                ? ` (${Math.round(appointment.noShowProbability * 100)}%)`
                                : ""}
                              {appointment.noShowRationale
                                ? ` - ${appointment.noShowRationale}`
                                : ""}
                            </p>
                          ) : null}
                          <p className="text-sm text-muted-foreground">
                            {shortPatientName(appointment.patientDisplayName)}{" "}
                            ·{" "}
                            {appointment.modality === "in_person"
                              ? "In-person"
                              : "Telehealth"}{" "}
                            · {appointment.status.replaceAll("_", " ")}
                          </p>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/staff/session/${appointment.appointmentId}`}
                          >
                            Open session
                          </Link>
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No appointments scheduled for today.
                  </p>
                )}
              </CardContent>
            </Card>

            {openAlerts.length > 0 ? (
              <section className="space-y-4">
                <Alert variant="destructive">
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  <AlertTitle>Open clinical safety alerts</AlertTitle>
                  <AlertDescription>
                    Document first clinical contact as soon as the patient has
                    been reached. Response time is calculated from alert
                    creation.
                  </AlertDescription>
                </Alert>

                <div className="grid gap-4">
                  {openAlerts.map((alert) => (
                    <Card key={alert._id} className="border-destructive/30">
                      <CardHeader>
                        <CardTitle className="flex flex-wrap items-center gap-2">
                          <span>{alert.alertType.replaceAll("_", " ")}</span>
                          <Badge variant="secondary">{alert.severity}</Badge>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4 text-sm">
                        <p className="text-muted-foreground">{alert.message}</p>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div>
                            <p className="text-xs text-muted-foreground">
                              Email
                            </p>
                            <p>{alert.emailStatus ?? "pending"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">SMS</p>
                            <p>{alert.smsStatus ?? "pending"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">
                              Primary therapist
                            </p>
                            <p>{alert.primaryTherapistStatus ?? "pending"}</p>
                          </div>
                        </div>
                        <form
                          action={recordClinicalContact}
                          className="grid gap-3 sm:grid-cols-[160px_1fr_auto]"
                        >
                          <input
                            type="hidden"
                            name="alertId"
                            value={alert._id}
                          />
                          <select
                            name="contactMethod"
                            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                            defaultValue="phone"
                          >
                            <option value="phone">Phone</option>
                            <option value="sms">SMS</option>
                            <option value="video">Video</option>
                            <option value="in_person">In person</option>
                            <option value="other">Other</option>
                          </select>
                          <input
                            name="notes"
                            placeholder="Brief contact note"
                            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                          />
                          <Button type="submit">Document contact</Button>
                        </form>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="grid gap-4">
              <Card className="hidden">
                <CardHeader>
                  <CardTitle>Today&apos;s schedule</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {todayAppointments.length ? (
                    <div className="space-y-2">
                      {todayAppointments.map((appointment) => (
                        <div
                          key={appointment.appointmentId}
                          className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold">
                              {formatTimeRange(
                                appointment.scheduledStart,
                                appointment.scheduledEnd,
                              )}
                            </p>
                            {appointment.noShowRisk === "high" ? (
                              <p className="text-xs text-destructive">
                                High no-show risk
                                {typeof appointment.noShowProbability ===
                                "number"
                                  ? ` (${Math.round(appointment.noShowProbability * 100)}%)`
                                  : ""}
                                {appointment.noShowRationale
                                  ? ` - ${appointment.noShowRationale}`
                                  : ""}
                              </p>
                            ) : null}
                            <p className="text-sm text-muted-foreground">
                              {shortPatientName(appointment.patientDisplayName)}{" "}
                              ·{" "}
                              {appointment.modality === "in_person"
                                ? "In-person"
                                : "Telehealth"}{" "}
                              · {appointment.status.replaceAll("_", " ")}
                            </p>
                          </div>
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/staff/session/${appointment.appointmentId}`}
                            >
                              Open session
                            </Link>
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No appointments scheduled for today.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Upcoming visits (next 14 days)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {upcomingAppointments.length ? (
                    <div className="space-y-2">
                      {upcomingAppointments.map((appt) => (
                        <div
                          key={appt.appointmentId}
                          className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold">
                              {new Date(appt.scheduledStart).toLocaleString(
                                [],
                                {
                                  weekday: "short",
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                },
                              )}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {shortPatientName(appt.patientDisplayName)} ·{" "}
                              {appt.modality === "in_person"
                                ? "In-person"
                                : "Telehealth"}{" "}
                              · {appt.status.replaceAll("_", " ")}
                            </p>
                          </div>
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/staff/session/${appt.appointmentId}`}>
                              Open session
                            </Link>
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No appointments in the next 14 days.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>My patients</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {panelPatients.length ? (
                    <div className="space-y-2">
                      {panelPatients.map((patient) => (
                        <div
                          key={patient.patientId}
                          className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold">
                              {shortPatientName(patient.patientDisplayName)}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              Intake status:{" "}
                              <span className="capitalize">
                                {patient.patientStatus}
                              </span>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Last session:{" "}
                              {patient.lastSessionAt
                                ? new Date(
                                    patient.lastSessionAt,
                                  ).toLocaleDateString()
                                : "—"}{" "}
                              · Next session:{" "}
                              {patient.nextSessionAt
                                ? new Date(
                                    patient.nextSessionAt,
                                  ).toLocaleDateString()
                                : "—"}
                            </p>
                          </div>
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/staff/patients/${patient.patientId}`}>
                              View chart
                            </Link>
                          </Button>
                        </div>
                      ))}
                      <div className="pt-2">
                        <Button asChild variant="ghost" size="sm">
                          <Link href="/staff/patients">View all</Link>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No patients assigned yet.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Notes queue</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {pendingNotes.length ? (
                    <div className="space-y-2">
                      {pendingNotes.map((note) => {
                        const isOverdue = note.status === "overdue";
                        return (
                          <div
                            key={note.noteId}
                            className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="space-y-1">
                              <p className="text-sm font-semibold">
                                {shortPatientName(note.patientDisplayName)}
                              </p>
                              <p
                                className={
                                  isOverdue
                                    ? "text-sm font-semibold text-destructive"
                                    : "text-sm text-muted-foreground"
                                }
                              >
                                {note.sessionDate
                                  ? new Date(
                                      note.sessionDate,
                                    ).toLocaleDateString()
                                  : "Session date TBD"}{" "}
                                · {note.status.replaceAll("_", " ")}
                              </p>
                            </div>
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/staff/notes/${note.noteId}`}>
                                Open note
                              </Link>
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      All notes are signed and current.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Quick actions</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <Button asChild variant="outline" className="justify-start">
                    <Link href="/staff/actions/start-session">
                      <CalendarCheck className="size-4" aria-hidden="true" />
                      Start unscheduled session
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="justify-start">
                    <Link href="/staff/actions/add-note">
                      <NotebookPen className="size-4" aria-hidden="true" />
                      Add patient note
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="justify-start">
                    <Link href="/staff/actions/message">
                      <MessageSquareText
                        className="size-4"
                        aria-hidden="true"
                      />
                      Message a patient
                    </Link>
                  </Button>
                  {role === "supervisor" ? (
                    <Button asChild variant="outline" className="justify-start">
                      <Link href="/staff/supervision">
                        <Users className="size-4" aria-hidden="true" />
                        Open supervision queue
                      </Link>
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}
