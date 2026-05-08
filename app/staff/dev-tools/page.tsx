import { currentUser } from "@clerk/nextjs/server";
import { FlaskConical, Video } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { ensureAppUserSynced } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function StaffDevToolsPage() {
  if (process.env.NODE_ENV === "production") {
    redirect("/staff");
  }

  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  await ensureAppUserSynced();
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  const seed = await getConvexServerClient().mutation(
    api.devSeed.seedTestSession,
    {
      actorClerkUserId: user.id,
      actorEmail: primaryEmail?.emailAddress,
    },
  );

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8">
      <section className="mx-auto max-w-5xl space-y-6">
        <div>
          <Badge variant="secondary" className="mb-3">
            Local development
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Staff dev tools
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            This creates a real therapist, patient, appointment, and session row
            for local E2E call testing.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Video className="size-5" aria-hidden="true" />
              E2E call test links
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Button asChild>
              <Link href={seed.therapistPath}>
                <FlaskConical className="size-4" aria-hidden="true" />
                Open therapist session
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={seed.patientPath}>Open patient session</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Seeded records</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm text-muted-foreground">
            <p>Appointment: {seed.appointmentId}</p>
            <p>Session: {seed.sessionId}</p>
            <p>Therapist: {seed.therapistId}</p>
            <p>Patient: {seed.patientId}</p>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
