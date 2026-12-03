import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  ClipboardList,
  Home,
  Mail,
  FileText,
  HeartPulse,
  NotebookPen,
  Phone,
  ReceiptText,
  ShieldCheck,
  Video,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ClinicalChartActions,
  PatientAssignmentEditor,
  PatientDemographicsEditor,
} from "@/components/staff/patient-chart-editor";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { StaffPatientTimeline } from "@/components/patient-timeline/staff-patient-timeline";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

function formatDateTime(value?: number | null) {
  if (!value) return "None";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDate(value?: number | null) {
  if (!value) return "None";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function titleCase(value: string) {
  return value.replaceAll("_", " ");
}

function patientHeaderName(patient: {
  displayName?: string | null;
  rawDisplayName?: string | null;
  dateOfBirth?: string | null;
}) {
  const displayName = patient.displayName?.trim();
  if (displayName && displayName !== "Encrypted patient intake") {
    return displayName;
  }

  const rawDisplayName = patient.rawDisplayName?.trim();
  if (rawDisplayName && rawDisplayName !== "Encrypted patient intake") {
    return rawDisplayName;
  }

  return patient.dateOfBirth
    ? `Patient DOB ${patient.dateOfBirth}`
    : "Patient demographics needed";
}

function FieldValue({ value }: { value?: string | null }) {
  return (
    <p className="mt-1 min-h-5 text-sm font-semibold">
      {value?.trim() || "Not on file"}
    </p>
  );
}

export default async function StaffPatientChartPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const devRole = await getDevRoleOverride();
  const { patientId } = await props.params;

  const convex = getConvexServerClient();
  const chart = await convex.query(api.patientChart.getSummaryForStaff, {
    actorClerkUserId: clerkUserId,
    devRole,
    patientId: patientId as Id<"patients">,
  });

  if (!chart) {
    notFound();
  }

  const nextAppointment = chart.appointments.upcoming[0] ?? null;
  const nextOpenableAppointment =
    chart.appointments.upcoming.find(
      (appointment) => appointment.canOpenSession,
    ) ?? null;
  const lastAppointment = chart.appointments.recent[0] ?? null;
  const patientName = patientHeaderName(chart.patient);
  const assignableTherapists = await convex.query(
    api.patientChart.listAssignableTherapistsForStaff,
    {
      actorClerkUserId: clerkUserId,
      devRole,
      patientId: patientId as Id<"patients">,
    },
  );
  const latestScreening = chart.risk.latestScreenings[0] ?? null;
  const openAlerts = chart.risk.openAlerts.length;
  const hasClinicalRisk =
    openAlerts > 0 || chart.risk.latestScreenings.some((item) => item.highRisk);

  const quickLinks = [
    {
      label: "Authorizations",
      href: `/staff/patients/${patientId}/authorizations`,
      icon: ShieldCheck,
      value: `${chart.operations.authorizations.active} active`,
    },
    {
      label: "Treatment plan",
      href: `/staff/patients/${patientId}/treatment-plan`,
      icon: ClipboardList,
      value: chart.clinical.treatmentPlan?.status ?? "No plan",
    },
    {
      label: "Homework",
      href: `/staff/patients/${patientId}/homework`,
      icon: NotebookPen,
      value: `${chart.operations.homework.active} active`,
    },
    {
      label: "Reports",
      href: `/staff/patients/${patientId}/reports`,
      icon: AlertTriangle,
      value: `${chart.operations.reportsCount} filed`,
    },
    {
      label: "Recordings",
      href: `/staff/patients/${patientId}/recordings`,
      icon: Video,
      value: `${chart.operations.recordingsCount} files`,
    },
    {
      label: "Notes",
      href: "/staff/notes",
      icon: FileText,
      value: `${chart.clinical.unsignedNotesCount} unsigned`,
    },
  ];

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-6">
        <header className="rounded-lg border border-border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Staff chart</Badge>
                <Badge variant={hasClinicalRisk ? "destructive" : "outline"}>
                  {hasClinicalRisk ? "Risk review needed" : "No open risk"}
                </Badge>
                <Badge variant="outline" className="capitalize">
                  {chart.patient.status}
                </Badge>
                <Badge variant="outline" className="capitalize">
                  {chart.viewerRole}
                </Badge>
              </div>
              <h1 className="text-3xl font-semibold tracking-tight">
                {patientName}
              </h1>
              {chart.patient.demographicsMissing ? (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Missing:{" "}
                  {chart.patient.missingDemographicFields.length
                    ? chart.patient.missingDemographicFields.join(", ")
                    : "patient demographics"}
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/staff/patients">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Back
                </Link>
              </Button>
              {nextOpenableAppointment ? (
                <Button asChild>
                  <Link
                    href={`/staff/session/${nextOpenableAppointment.appointmentId}`}
                  >
                    <Video className="size-4" aria-hidden="true" />
                    Open next session
                  </Link>
                </Button>
              ) : nextAppointment ? (
                <Button disabled variant="outline">
                  <Video className="size-4" aria-hidden="true" />
                  Assigned to {nextAppointment.therapistDisplayName}
                </Button>
              ) : (
                <Button asChild>
                  <Link href="/staff/availability">
                    <CalendarCheck className="size-4" aria-hidden="true" />
                    Schedule care
                  </Link>
                </Button>
              )}
              <PatientDemographicsEditor
                clerkUserId={clerkUserId}
                devRole={devRole}
                patientId={patientId as Id<"patients">}
                patient={{
                  displayName: patientName,
                  dateOfBirth: chart.patient.dateOfBirth,
                  phone: chart.patient.phone,
                  email: chart.patient.email,
                  addressLine1: chart.patient.addressLine1,
                  addressLine2: chart.patient.addressLine2,
                  city: chart.patient.city,
                  stateOfResidence: chart.patient.stateOfResidence,
                  postalCode: chart.patient.postalCode,
                }}
              />
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Legal name</p>
              <FieldValue value={patientName} />
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Date of birth</p>
              <FieldValue value={chart.patient.dateOfBirth} />
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Phone className="size-3" aria-hidden="true" />
                Phone
              </p>
              <FieldValue value={chart.patient.phone} />
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Mail className="size-3" aria-hidden="true" />
                Email
              </p>
              <FieldValue value={chart.patient.email} />
            </div>
            <div className="rounded-md border border-border bg-background p-3 md:col-span-2">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Home className="size-3" aria-hidden="true" />
                Address
              </p>
              <FieldValue value={chart.patient.formattedAddress} />
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    Assigned therapist
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold">
                    {chart.assignment?.therapistDisplayName ?? "Unassigned"}
                  </p>
                </div>
                <PatientAssignmentEditor
                  clerkUserId={clerkUserId}
                  devRole={devRole}
                  patientId={patientId as Id<"patients">}
                  therapists={assignableTherapists}
                  currentTherapistId={chart.assignment?.therapistId ?? null}
                  allowUnassign={chart.viewerRole !== "therapist"}
                />
              </div>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Next session</p>
              <p className="mt-1 text-sm font-semibold">
                {formatDateTime(nextAppointment?.startsAt)}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Last session</p>
              <p className="mt-1 text-sm font-semibold">
                {formatDateTime(lastAppointment?.startsAt)}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Contact</p>
              <p className="mt-1 truncate text-sm font-semibold">
                {chart.patient.phone ?? chart.patient.email ?? "Not on file"}
              </p>
            </div>
          </div>
        </header>

        <section className="grid gap-4 lg:grid-cols-3">
          <Card className={openAlerts ? "border-destructive/40" : ""}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <HeartPulse className="size-4" aria-hidden="true" />
                  Risk and screenings
                </CardTitle>
                <ClinicalChartActions
                  clerkUserId={clerkUserId}
                  devRole={devRole}
                  patientId={patientId as Id<"patients">}
                />
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Open alerts</span>
                <Badge variant={openAlerts ? "destructive" : "secondary"}>
                  {openAlerts}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Latest screening</span>
                <span className="font-medium">
                  {latestScreening
                    ? `${latestScreening.type.toUpperCase()} ${latestScreening.totalScore}`
                    : "None"}
                </span>
              </div>
              <div className="grid gap-2">
                {chart.risk.latestScreenings.slice(0, 3).map((screening) => (
                  <div
                    key={screening.screeningId}
                    className="flex items-center justify-between rounded-md border p-2"
                  >
                    <span className="uppercase">{screening.type}</span>
                    <span className="text-muted-foreground">
                      {screening.totalScore} | {titleCase(screening.severity)}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText className="size-4" aria-hidden="true" />
                  Clinical record
                </CardTitle>
                <ClinicalChartActions
                  clerkUserId={clerkUserId}
                  devRole={devRole}
                  patientId={patientId as Id<"patients">}
                />
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Unsigned notes</span>
                <Badge variant="secondary">
                  {chart.clinical.unsignedNotesCount}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Diagnoses</span>
                <span className="font-medium">
                  {chart.clinical.diagnoses.length
                    ? chart.clinical.diagnoses
                        .slice(0, 2)
                        .map((diagnosis) => diagnosis.code)
                        .join(", ")
                    : "None"}
                </span>
              </div>
              <div className="rounded-md border p-3">
                <p className="font-medium">
                  {chart.clinical.treatmentPlan?.title ?? "No treatment plan"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {chart.clinical.treatmentPlan
                    ? `v${chart.clinical.treatmentPlan.version} | ${chart.clinical.treatmentPlan.status} | review ${formatDate(chart.clinical.treatmentPlan.nextReviewDueAt)}`
                    : "Create a treatment plan before the next review cycle."}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ReceiptText className="size-4" aria-hidden="true" />
                Operations
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Authorizations</span>
                <span className="font-medium">
                  {chart.operations.authorizations.active} active
                  {chart.operations.authorizations.expiringSoon
                    ? `, ${chart.operations.authorizations.expiringSoon} expiring`
                    : ""}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Homework</span>
                <span className="font-medium">
                  {chart.operations.homework.active} active
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Billing</span>
                <span className="font-medium">
                  {chart.operations.billing.openCharges} open charge
                  {chart.operations.billing.openCharges === 1 ? "" : "s"}
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Button
                key={item.label}
                asChild
                variant="outline"
                className="h-auto justify-start p-3"
              >
                <Link href={item.href}>
                  <Icon className="size-4" aria-hidden="true" />
                  <span className="grid text-left">
                    <span>{item.label}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {item.value}
                    </span>
                  </span>
                </Link>
              </Button>
            );
          })}
        </section>

        <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            <StaffPatientTimeline
              clerkUserId={clerkUserId}
              devRole={devRole}
              patientId={patientId as Id<"patients">}
            />
          </div>

          <aside className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Upcoming appointments
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {chart.appointments.upcoming.length ? (
                  chart.appointments.upcoming.map((appointment) => {
                    const content = (
                      <>
                        <p className="font-medium">
                          {formatDateTime(appointment.startsAt)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {titleCase(appointment.visitType)} |{" "}
                          {appointment.modality === "in_person"
                            ? "In-person"
                            : "Telehealth"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Therapist: {appointment.therapistDisplayName}
                        </p>
                        {!appointment.canOpenSession ? (
                          <Badge variant="secondary" className="mt-2">
                            Assigned to another clinician
                          </Badge>
                        ) : null}
                      </>
                    );

                    return appointment.canOpenSession ? (
                      <Link
                        key={appointment.appointmentId}
                        href={`/staff/session/${appointment.appointmentId}`}
                        className="block rounded-md border p-3 hover:bg-muted/40"
                      >
                        {content}
                      </Link>
                    ) : (
                      <div
                        key={appointment.appointmentId}
                        className="rounded-md border bg-muted/20 p-3"
                      >
                        {content}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-muted-foreground">
                    No upcoming appointments.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Active goals</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {chart.clinical.treatmentPlan?.goals.length ? (
                  chart.clinical.treatmentPlan.goals.slice(0, 4).map((goal) => (
                    <div key={goal.goalId} className="rounded-md border p-3">
                      <p className="font-medium">{goal.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {titleCase(goal.status)}
                        {goal.targetDate
                          ? ` | target ${formatDate(goal.targetDate)}`
                          : ""}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-muted-foreground">
                    No active goals captured.
                  </p>
                )}
              </CardContent>
            </Card>
          </aside>
        </section>
      </section>
    </main>
  );
}
