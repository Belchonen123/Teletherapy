import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { FileText } from "lucide-react";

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
import { MandatoryReportEditor } from "@/components/mandatory-reporting/mandatory-report-editor";

export default async function MandatoryReportPage(props: {
  params: Promise<{ reportId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const { reportId } = await props.params;
  const convex = getConvexServerClient();
  const report = await convex.query(api.mandatoryReports.getForActor, {
    actorClerkUserId: userId,
    reportId: reportId as Id<"mandatoryReports">,
  });

  if (!report) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-sm text-muted-foreground sm:px-6">
        Report not available.
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <FileText className="size-4" aria-hidden="true" />
              Mandatory report
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Report</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Type: {report.reportType.replaceAll("_", " ")} · Status:{" "}
              {report.status}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/staff/patients/${String(report.patientId)}/reports`}>
              Back
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Documentation</CardTitle>
            <CardDescription>
              Access is restricted to the reporting therapist, supervisors, and
              legal admins.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MandatoryReportEditor
              clerkUserId={userId}
              reportId={reportId}
              initial={report}
            />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
