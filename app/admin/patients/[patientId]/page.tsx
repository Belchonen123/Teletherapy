import { notFound } from "next/navigation";

import { assignGad7ToPatient } from "@/app/actions/screening-assignments";
import { ScreeningTrendChart } from "@/components/admin/screening-trend-chart";
import { TranscriptSearch } from "@/components/admin/transcript-search";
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
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { decryptField } from "@/lib/field-encryption";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { auth } from "@clerk/nextjs/server";

type ScreeningRow = {
  _id: string;
  completedAt: number;
  screeningType: string;
  totalScore: number;
  severity: string;
  durationMs?: number;
};

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

function resolvePatientDisplayName(patient: {
  displayName: string;
  encryptedFirstName?: string;
  encryptedLastName?: string;
  encryptedPreferredName?: string;
  linkedUser?: {
    firstName?: string;
    lastName?: string;
    email?: string;
  } | null;
}) {
  const storedName = patient.displayName.trim();

  if (storedName && storedName !== "Encrypted patient intake") {
    return storedName;
  }

  const preferredName = safeDecryptField(patient.encryptedPreferredName)?.trim();
  if (preferredName) {
    return preferredName;
  }

  const firstName = safeDecryptField(patient.encryptedFirstName)?.trim() ?? "";
  const lastName = safeDecryptField(patient.encryptedLastName)?.trim() ?? "";
  const legalName = `${firstName} ${lastName}`.trim();

  if (legalName) {
    return legalName;
  }

  const linkedName = [
    patient.linkedUser?.firstName?.trim(),
    patient.linkedUser?.lastName?.trim(),
  ]
    .filter(Boolean)
    .join(" ");

  return linkedName || patient.linkedUser?.email || "Patient name pending";
}

function safeDecryptField(value?: string) {
  try {
    return decryptField(value);
  } catch {
    return undefined;
  }
}

export default async function AdminPatientChartPage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  await requireRole("admin");
  const { userId } = await auth();
  if (!userId) {
    notFound();
  }
  const devRole = await getDevRoleOverride();

  const { patientId } = await params;
  const chart = await getConvexServerClient().query(
    api.screenings.patientChart,
    {
      actorClerkUserId: userId,
      actorDevRole: devRole,
      patientId: patientId as Id<"patients">,
    },
  );

  if (!chart) {
    notFound();
  }

  const clinicalSummary = decryptField(
    chart.intakeResponse?.encryptedClinicalSummary,
  );

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-6xl space-y-6">
        <div>
          <Badge variant="secondary" className="mb-3">
            Patient chart
          </Badge>
          <h1 className="text-3xl font-semibold tracking-normal">
            {resolvePatientDisplayName({
              ...chart.patient,
              linkedUser: chart.linkedUser,
            })}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Screening trends, assignments, and re-screening tasks.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
          <Card>
            <CardHeader>
              <CardTitle>PHQ-9 and GAD-7 trends</CardTitle>
              <CardDescription>
                Scores over time help the care team see whether symptoms are
                improving, steady, or worsening.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ScreeningTrendChart screenings={chart.screenings} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Assign GAD-7</CardTitle>
              <CardDescription>
                Creates a chart task so staff can re-administer anxiety
                screening later.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={assignGad7ToPatient} className="space-y-3">
                <input
                  type="hidden"
                  name="patientId"
                  value={chart.patient._id}
                />
                <textarea
                  name="reason"
                  rows={3}
                  placeholder="Reason, for example: monthly re-screening"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                />
                <Button type="submit" className="w-full">
                  Assign GAD-7
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Presenting concerns summary</CardTitle>
            <CardDescription>
              AI-assisted pre-session summary from the patient intake.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {clinicalSummary ? (
              <div className="rounded-lg border border-border bg-muted/50 p-4 leading-6 text-muted-foreground">
                <p className="whitespace-pre-line">{clinicalSummary}</p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                No presenting concerns intake has been submitted yet.
              </p>
            )}
            {chart.intakeResponse ? (
              <div className="flex flex-wrap gap-2">
                {chart.intakeResponse.symptoms.map((symptom: string) => (
                  <Badge
                    key={symptom}
                    variant="secondary"
                    className="capitalize"
                  >
                    {symptom}
                  </Badge>
                ))}
                {chart.intakeResponse.specialtyInterests.map((interest: string) => (
                  <Badge
                    key={interest}
                    variant="secondary"
                    className="capitalize"
                  >
                    {interest.replace("_", " ")}
                  </Badge>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Transcript search</CardTitle>
            <CardDescription>
              Search past transcript segments (PHI). Results include edited text
              when available.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TranscriptSearch
              actorClerkUserId={userId}
              patientId={patientId as Id<"patients">}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Screening history</CardTitle>
            <CardDescription>
              Completed PHQ-9 and GAD-7 screenings saved to this patient chart.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Score</th>
                    <th className="px-4 py-3 font-medium">Severity</th>
                    <th className="py-3 pl-4 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {(chart.screenings as ScreeningRow[]).map((screening) => (
                    <tr
                      key={screening._id}
                      className="border-b border-border/70"
                    >
                      <td className="py-4 pr-4">
                        {formatDate(screening.completedAt)}
                      </td>
                      <td className="px-4 py-4 uppercase">
                        {screening.screeningType}
                      </td>
                      <td className="px-4 py-4 font-medium">
                        {screening.totalScore}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant="secondary" className="capitalize">
                          {screening.severity.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="py-4 pl-4 text-muted-foreground">
                        {screening.durationMs
                          ? `${Math.round(screening.durationMs / 1000)}s`
                          : "Not tracked"}
                      </td>
                    </tr>
                  ))}
                  {chart.screenings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 text-center text-muted-foreground"
                      >
                        No screenings completed yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
