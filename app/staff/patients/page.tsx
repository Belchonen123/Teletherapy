import Link from "next/link";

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

export default async function StaffPatientsPage() {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const convex = getConvexServerClient();
  const panel = await convex.query(api.therapistPatients.getPanelForTherapist, {
    actorClerkUserId: clerkUserId,
    limit: 25,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Patients</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Open a chart to review timeline, screenings, notes, homework, and
              plan status.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {(panel ?? []).map((row) => (
            <Card key={String(row.patientId)}>
              <CardHeader>
                <CardTitle className="text-base">
                  {row.patientDisplayName}
                </CardTitle>
                <CardDescription>
                  Status: {row.patientStatus}
                  {row.lastSessionAt
                    ? ` · Last seen ${new Date(row.lastSessionAt).toLocaleDateString()}`
                    : ""}
                  {row.nextSessionAt
                    ? ` · Next ${new Date(row.nextSessionAt).toLocaleDateString()}`
                    : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex gap-2">
                <Button asChild>
                  <Link href={`/staff/patients/${row.patientId}`}>
                    Open timeline
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link
                    href={`/staff/patients/${row.patientId}/treatment-plan`}
                  >
                    Treatment plan
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/staff/patients/${row.patientId}/homework`}>
                    Homework
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>

        {!panel?.length ? (
          <Card>
            <CardHeader>
              <CardTitle>No assigned patients</CardTitle>
              <CardDescription>
                Patient assignments will appear here once linked to your
                therapist profile.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}
      </section>
    </main>
  );
}
