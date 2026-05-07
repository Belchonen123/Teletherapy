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
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function PatientReportsPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const { patientId } = await props.params;

  const convex = getConvexServerClient();
  const reports = await convex.query(api.mandatoryReports.listForPatient, {
    actorClerkUserId: clerkUserId,
    patientId: patientId as Id<"patients">,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Reports</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Mandatory reporting and duty-to-warn documentation (restricted
              access).
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${patientId}`}>Back</Link>
            </Button>
            <Button asChild>
              <Link href={`/staff/patients/${patientId}/reports/new`}>
                New report
              </Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Mandatory reports</CardTitle>
            <CardDescription>
              Initiated reports notify supervisor/legal admin immediately.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!reports.length ? (
              <p className="text-sm text-muted-foreground">No reports yet.</p>
            ) : (
              reports.map((r) => (
                <div
                  key={String(r.reportId)}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="text-sm">
                    <div className="font-semibold">
                      {r.reportType.replaceAll("_", " ")} · {r.status}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(r.createdAt).toLocaleString()} · State {r.state}{" "}
                      · Legal hold {r.legalHold ? "on" : "off"}
                    </div>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/staff/reports/mandatory/${String(r.reportId)}`}
                    >
                      Open
                    </Link>
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
