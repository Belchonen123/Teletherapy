import Link from "next/link";

import { auth } from "@clerk/nextjs/server";
import { Video } from "lucide-react";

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
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { StaffVideoSessionClient } from "./session-client";

export default async function StaffSessionPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { appointmentId } = await params;
  const devRole = await getDevRoleOverride();
  const convex = getConvexServerClient();
  const sessionId = await convex.mutation(
    api.video.getOrCreateSessionForAppointment,
    {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
      devRole,
    },
  );
  const consent = await convex.query(api.video.consentText, {});
  const status = await convex.query(api.video.getSessionStatus, {
    actorClerkUserId: userId,
    appointmentId: appointmentId as Id<"appointments">,
    devRole,
  });
  const homeworkSummary = await convex.query(
    api.homework.summaryForAppointment,
    {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
    },
  );

  if (!status) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Session not available.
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
              <Video className="size-4" aria-hidden="true" />
              Video session
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Start session
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Confirm consent before joining.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Homework snapshot</CardTitle>
            <CardDescription>
              Quick completion patterns before you join. Use the patient
              homework page for details.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-muted-foreground">
              {homeworkSummary ? (
                <>
                  Completed {homeworkSummary.completedLast7} of{" "}
                  {homeworkSummary.assignedLast7} assigned in the last 7 days.
                  {homeworkSummary.openCount
                    ? ` ${homeworkSummary.openCount} still open.`
                    : " No open items."}
                </>
              ) : (
                "No homework data for this appointment."
              )}
            </div>
            {homeworkSummary ? (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/staff/patients/${homeworkSummary.patientId}/homework`}
                >
                  Open homework
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Telehealth consent</CardTitle>
            <CardDescription>
              Both parties must consent before joining.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StaffVideoSessionClient
              clerkUserId={userId}
              appointmentId={appointmentId as Id<"appointments">}
              sessionId={sessionId}
              consent={consent}
              initialStatus={status}
            />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
