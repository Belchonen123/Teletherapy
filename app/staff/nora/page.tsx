import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Search,
  Sparkles,
  Video,
} from "lucide-react";

import {
  bookNoraSandboxVisit,
  rankNoraMatches,
} from "@/app/actions/nora";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

type NoraActivityRow = {
  _id: string;
  workflowKey: string;
  actionType: string;
  toolSlug?: string;
  outcome: string;
  outputSummary?: string;
  entityType?: string;
  entityId?: string;
  createdAt: number;
};

function describeNoraActivity(row: NoraActivityRow) {
  const key = row.toolSlug ?? row.workflowKey;
  const summary = row.outputSummary ?? row.outcome;
  const entity =
    row.entityType && row.entityId
      ? `${row.entityType} ${row.entityId.slice(0, 10)}`
      : undefined;

  if (row.outcome === "escalated") {
    return {
      icon: AlertTriangle,
      title: "Nora routed this to human review",
      detail:
        summary === "booking conflict"
          ? "A scheduling conflict blocked automatic booking."
          : summary,
      result: "Needs staff review",
      badge: "Escalated",
      tone: "warning" as const,
      entity,
    };
  }

  if (key === "rank_matches" || row.workflowKey === "matching.rank") {
    return {
      icon: Sparkles,
      title: "Nora ranked therapist matches",
      detail: summary,
      result: "Match list updated",
      badge: "Matching",
      tone: "success" as const,
      entity,
    };
  }

  if (key === "book_appointment" || row.workflowKey.includes("booking")) {
    return {
      icon: CalendarCheck,
      title: "Nora booked a sandbox visit",
      detail:
        summary === "sandbox appointment booked"
          ? "Appointment record created for the selected patient and therapist."
          : summary,
      result: "Appointment created",
      badge: "Booking",
      tone: "success" as const,
      entity,
    };
  }

  if (key === "create_video_room" || row.workflowKey.includes("video_room")) {
    return {
      icon: Video,
      title: "Nora attached a video room",
      detail:
        summary === "sandbox video room attached"
          ? "Session now has a sandbox Daily room URL for visit testing."
          : summary,
      result: "Room ready",
      badge: "Video",
      tone: "success" as const,
      entity,
    };
  }

  if (
    key === "schedule_visit_reminders" ||
    row.workflowKey.includes("reminders")
  ) {
    return {
      icon: Clock,
      title: "Nora queued visit reminders",
      detail:
        summary === "existing reminder scheduler queued"
          ? "The existing reminder scheduler was asked to create visit reminders."
          : summary,
      result: "Reminder job queued",
      badge: "Reminders",
      tone: "success" as const,
      entity,
    };
  }

  return {
    icon: CheckCircle2,
    title: "Nora recorded an action",
    detail: summary,
    result: row.outcome,
    badge: row.actionType,
    tone: "neutral" as const,
    entity,
  };
}

export default async function StaffNoraPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const params = await searchParams;
  const patientSearch = param(params.patientSearch) ?? "";
  const therapistSearch = param(params.therapistSearch) ?? "";
  const selectedPatientId = param(params.patientId) ?? "";
  const selectedTherapistId = param(params.therapistId) ?? "";
  const devRole = await getDevRoleOverride();
  const convex = getConvexServerClient();

  const [patients, therapists, activity] = await Promise.all([
    convex.query(api.therapistPatients.searchForStaff, {
      actorClerkUserId: user.id,
      devRole,
      searchText: patientSearch,
      limit: 8,
    }),
    convex.query(api.therapists.listForDirectory, {
      searchText: therapistSearch || undefined,
      limit: 8,
    }),
    convex.query(api.nora.listRecentNoraActivity, {
      actorClerkUserId: user.id,
      limit: 12,
    }),
  ]);

  const selectedPatient =
    patients.find((p) => String(p.patientId) === selectedPatientId) ??
    patients[0] ??
    null;
  const selectedTherapist =
    therapists.find((t) => String(t._id) === selectedTherapistId) ??
    therapists[0] ??
    null;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Nora booking worker
            </h1>
            <p className="text-sm text-muted-foreground">
              Sandbox matching, visit booking, video-room setup, and reminder
              scheduling on top of the existing appointment stack.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/matching">Matching</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/schedule">Schedule</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Select patient</h2>
            <form action="/staff/nora" className="mb-3 flex gap-2">
              <input
                type="hidden"
                name="therapistSearch"
                value={therapistSearch}
              />
              <Input
                name="patientSearch"
                defaultValue={patientSearch}
                placeholder="Search patients"
              />
              <Button type="submit" variant="outline">
                <Search className="size-4" aria-hidden="true" />
              </Button>
            </form>
            <div className="space-y-2">
              {patients.map((patient) => (
                <div
                  key={patient.patientId}
                  className="flex items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {patient.patientDisplayName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {String(patient.patientId)}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/staff/nora?patientId=${String(patient.patientId)}&patientSearch=${encodeURIComponent(patientSearch)}&therapistSearch=${encodeURIComponent(therapistSearch)}&therapistId=${encodeURIComponent(selectedTherapistId)}`}
                    >
                      Use
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Select therapist</h2>
            <form action="/staff/nora" className="mb-3 flex gap-2">
              <input
                type="hidden"
                name="patientSearch"
                value={patientSearch}
              />
              <input
                type="hidden"
                name="patientId"
                value={selectedPatientId}
              />
              <Input
                name="therapistSearch"
                defaultValue={therapistSearch}
                placeholder="Search therapists"
              />
              <Button type="submit" variant="outline">
                <Search className="size-4" aria-hidden="true" />
              </Button>
            </form>
            <div className="space-y-2">
              {therapists.map((therapist) => (
                <div
                  key={therapist._id}
                  className="flex items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {therapist.displayName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {therapist.specialties.slice(0, 2).join(", ") ||
                        therapist.credentials ||
                        "Therapist profile"}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/staff/nora?therapistId=${String(therapist._id)}&therapistSearch=${encodeURIComponent(therapistSearch)}&patientSearch=${encodeURIComponent(patientSearch)}&patientId=${encodeURIComponent(selectedPatientId)}`}
                    >
                      Use
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <Search className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Rank matches</h2>
                <p className="text-xs text-muted-foreground">
                  Saves Nora-ranked match cache and escalates low-confidence
                  matching.
                </p>
              </div>
            </div>
            <form action={rankNoraMatches} className="grid gap-3">
              <input
                type="hidden"
                name="patientId"
                value={selectedPatient?.patientId ? String(selectedPatient.patientId) : ""}
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm">
                  <Label>Specialty</Label>
                  <Input name="specialty" placeholder="Anxiety" />
                </label>
                <label className="grid gap-1 text-sm">
                  <Label>Language</Label>
                  <Input name="language" placeholder="English" />
                </label>
                <label className="grid gap-1 text-sm">
                  <Label>Insurance</Label>
                  <Input name="insurance" placeholder="Medicaid" />
                </label>
              </div>
              <Button type="submit" disabled={!selectedPatient}>
                Rank matches
              </Button>
            </form>
          </Card>

          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <CalendarPlus className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Book sandbox visit</h2>
                <p className="text-xs text-muted-foreground">
                  Creates appointment, sandbox video room, and reminder jobs.
                </p>
              </div>
            </div>
            <form action={bookNoraSandboxVisit} className="grid gap-3">
              <input
                type="hidden"
                name="patientId"
                value={selectedPatient?.patientId ? String(selectedPatient.patientId) : ""}
              />
              <input
                type="hidden"
                name="therapistId"
                value={selectedTherapist?._id ? String(selectedTherapist._id) : ""}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  <Label>Visit type</Label>
                  <select
                    name="visitType"
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                    defaultValue="individual"
                  >
                    <option value="initial">initial</option>
                    <option value="individual">individual</option>
                    <option value="family">family</option>
                    <option value="group">group</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <Label>Modality</Label>
                  <select
                    name="modality"
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                    defaultValue="telehealth"
                  >
                    <option value="telehealth">telehealth</option>
                    <option value="in_person">in person</option>
                  </select>
                </label>
              </div>
              <Button type="submit" disabled={!selectedPatient || !selectedTherapist}>
                <Video className="mr-2 size-4" aria-hidden="true" />
                Book visit
              </Button>
            </form>
          </Card>
        </div>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Recent Nora activity</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Plain-English timeline of what Nora changed or queued.
              </p>
            </div>
            <Badge variant="secondary">{activity.length}</Badge>
          </div>
          {activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No Nora activity yet.
            </p>
          ) : (
            <div className="space-y-2">
              {activity.map((row) => {
                const description = describeNoraActivity(row);
                const Icon = description.icon;

                return (
                  <div
                    key={row._id}
                    className="grid gap-3 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <div className="flex min-w-0 gap-3">
                      <div
                        className={
                          description.tone === "warning"
                            ? "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-800"
                            : "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800"
                        }
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold">
                            {description.title}
                          </p>
                          <Badge variant="outline">{description.badge}</Badge>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {description.detail}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                          <span className="rounded-md bg-muted px-2 py-1">
                            Result: {description.result}
                          </span>
                          {description.entity ? (
                            <span className="rounded-md bg-muted px-2 py-1">
                              Target: {description.entity}
                            </span>
                          ) : null}
                          <span className="rounded-md bg-muted px-2 py-1">
                            Audit: {row.workflowKey}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground sm:justify-self-end">
                      <Clock className="size-3" aria-hidden="true" />
                      {formatWhen(row.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
