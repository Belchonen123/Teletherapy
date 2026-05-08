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
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { PatientVideoSessionClient } from "./session-client";

export default async function PatientSessionPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { appointmentId } = await params;
  const convex = getConvexServerClient();
  const appointmentDocId = appointmentId as Id<"appointments">;

  let sessionId: Id<"sessions"> | null = null;
  let consent: { version: string; title: string; body: string } | null = null;
  let status: Parameters<typeof PatientVideoSessionClient>[0]["initialStatus"] | null =
    null;

  try {
    sessionId = await convex.mutation(
      api.video.getOrCreateSessionForAppointment,
      {
        actorClerkUserId: userId,
        appointmentId: appointmentDocId,
      },
    );
    consent = await convex.query(api.video.consentText, {});
    status = await convex.query(api.video.getSessionStatus, {
      actorClerkUserId: userId,
      appointmentId: appointmentDocId,
    });
  } catch {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-foreground sm:px-6">
        <section className="mx-auto max-w-2xl rounded-lg border bg-card p-6">
          <Badge variant="secondary" className="mb-3">
            Video session
          </Badge>
          <h1 className="text-2xl font-semibold tracking-tight">
            Session is not available for this account.
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This can happen when the appointment belongs to a different patient
            or therapist view. Open the patient portal for this appointment or
            use the staff session link assigned to your therapist profile.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/patient/appointments">Patient appointments</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff dashboard</Link>
            </Button>
          </div>
        </section>
      </main>
    );
  }

  if (!sessionId || !consent || !status) {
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
              Join your session
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              You’ll be meeting with{" "}
              <span className="font-medium text-foreground">
                {status.therapistDisplayName}
              </span>{" "}
              {status.therapistCredentials
                ? `(${status.therapistCredentials})`
                : ""}
              .
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/patient/appointments">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Before you join</CardTitle>
            <CardDescription>
              Please confirm telehealth consent and test your devices.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PatientVideoSessionClient
              clerkUserId={userId}
              appointmentId={appointmentDocId}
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
