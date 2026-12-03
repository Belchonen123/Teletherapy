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

function isAuthorizationError(error: unknown) {
  return (
    error instanceof Error &&
    (error.message.includes("Not authorized") ||
      error.message.includes("Session not available"))
  );
}

function SessionUnavailable({ message }: { message: string }) {
  return (
    <main className="min-h-screen bg-background px-4 py-12 text-foreground sm:px-6">
      <section className="mx-auto max-w-xl">
        <Card>
          <CardHeader>
            <CardTitle>Session not available</CardTitle>
            <CardDescription>{message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/staff">Back to today</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/patients">Patient directory</Link>
            </Button>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}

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
  let sessionId: Id<"sessions">;
  let consent: Awaited<
    ReturnType<typeof convex.query<typeof api.video.consentText>>
  >;
  let status: Awaited<
    ReturnType<typeof convex.query<typeof api.video.getSessionStatus>>
  >;
  let homeworkSummary: Awaited<
    ReturnType<typeof convex.query<typeof api.homework.summaryForAppointment>>
  >;

  try {
    sessionId = await convex.mutation(
      api.video.getOrCreateSessionForAppointment,
      {
        actorClerkUserId: userId,
        appointmentId: appointmentId as Id<"appointments">,
        devRole,
      },
    );
    consent = await convex.query(api.video.consentText, {});
    status = await convex.query(api.video.getSessionStatus, {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
      devRole,
    });
    homeworkSummary = await convex.query(api.homework.summaryForAppointment, {
      actorClerkUserId: userId,
      appointmentId: appointmentId as Id<"appointments">,
    });
  } catch (error) {
    if (isAuthorizationError(error)) {
      return (
        <SessionUnavailable message="This session is assigned to another clinician or is not available to your current staff role." />
      );
    }
    throw error;
  }

  if (!status) {
    return (
      <SessionUnavailable message="The video room is not ready for this appointment yet." />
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
