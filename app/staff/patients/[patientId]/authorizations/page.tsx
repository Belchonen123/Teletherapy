import Link from "next/link";

import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { AuthorizationsClient } from "./ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default async function StaffPatientAuthorizationsPage(props: {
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
            <h1 className="text-2xl font-semibold tracking-tight">
              Prior authorizations
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Track authorized units, date ranges, and payer requirements.
              Booking will block when units are exhausted.
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}`}>Back to chart</Link>
            </Button>
          </div>
        </div>

        <AuthorizationsClient
          clerkUserId={clerkUserId}
          patientId={patientId as Id<"patients">}
        />
      </section>
    </main>
  );
}
