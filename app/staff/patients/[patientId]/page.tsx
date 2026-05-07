import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/server";
import type { Id } from "@/convex/_generated/dataModel";
import { StaffPatientTimeline } from "@/components/patient-timeline/staff-patient-timeline";

export default async function StaffPatientChartPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const { patientId } = await props.params;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Patient chart
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Timeline is the default view for quick pre-session review.
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/patients">Back</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}/authorizations`}>
                Authorizations
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}/treatment-plan`}>
                Treatment plan
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}/homework`}>
                Homework
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}/reports`}>Reports</Link>
            </Button>
          </div>
        </div>

        <StaffPatientTimeline
          clerkUserId={clerkUserId}
          patientId={patientId as Id<"patients">}
        />
      </section>
    </main>
  );
}
