import { ArrowLeft, CalendarCheck, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { recordTherapistBookingSelection } from "@/app/actions/matching";
import { auth } from "@clerk/nextjs/server";
import { BookingFlow } from "@/components/booking/booking-flow";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

function toText(values: string[]) {
  return values.length ? values.join(", ") : "Not specified";
}

export default async function TherapistBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ therapistId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in to book.
      </main>
    );
  }
  const { therapistId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const source =
    typeof resolvedSearchParams.source === "string"
      ? resolvedSearchParams.source
      : undefined;

  const convex = getConvexServerClient();
  const [therapist, settings] = await Promise.all([
    convex.query(api.therapists.getPublicProfile, {
      therapistId: therapistId as Id<"therapists">,
    }),
    convex.query(api.settings.getMine, { clerkUserId: userId }),
  ]);

  if (!therapist) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground">
        <p>Therapist not found.</p>
        <Button asChild variant="ghost" className="mt-3">
          <Link href="/patient/find-care">Back to directory</Link>
        </Button>
      </main>
    );
  }

  const patientTimezone =
    settings?.settings?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    "America/New_York";
  let activePatientId = await getActivePatientIdFromCookies();

  if (!activePatientId) {
    // Fallback: registration may have completed without the active-patient
    // cookie being written yet. Resolve the user's default patient context.
    const ctx = await convex.query(api.patients.resolveContextForActor, {
      actorClerkUserId: userId,
    });
    if (ctx?.allowed && ctx.patientId) {
      activePatientId = ctx.patientId as Id<"patients">;
    }
  }

  if (!activePatientId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 sm:px-6">
        <section className="mx-auto max-w-xl space-y-4 text-center">
          <h1 className="text-2xl font-semibold">Finish patient registration first</h1>
          <p className="text-sm text-muted-foreground">
            Booking needs an active patient profile. Complete intake at{" "}
            <Link href="/patient/register" className="underline">
              /patient/register
            </Link>{" "}
            to continue.
          </p>
          <div className="flex justify-center gap-2">
            <Button asChild>
              <Link href="/patient/register">Start registration</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/patient/find-care/${therapist._id}`}>Back to therapist</Link>
            </Button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <Button asChild variant="outline" className="w-fit">
          <Link href={`/patient/find-care/${therapist._id}`}>
            <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
            Back to profile
          </Link>
        </Button>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start gap-4">
              {therapist.photoUrl ? (
                <Image
                  src={therapist.photoUrl}
                  alt={`Profile photo of ${therapist.displayName}`}
                  width={88}
                  height={88}
                  className="h-22 w-22 rounded-md object-cover"
                />
              ) : null}
              <div>
                <CardTitle className="text-2xl">
                  Book with {therapist.displayName}
                </CardTitle>
                <CardDescription>
                  This is the booking request starter before full scheduling
                  integration in later prompts.
                </CardDescription>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge>Profile verified</Badge>
                  <Badge variant="secondary">Telehealth ready</Badge>
                  <Badge variant="outline">
                    {therapist.availabilityMode || "Flexible"}
                  </Badge>
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="grid gap-2 text-sm text-muted-foreground">
            <p>Specialties: {toText(therapist.specialties)}</p>
            <p>Modalities: {toText(therapist.modalities)}</p>
            <p>Languages: {toText(therapist.languages)}</p>
            <p>Insurance: {toText(therapist.acceptedInsurance)}</p>
            <p>
              New patients:{" "}
              <span className="font-medium text-foreground">
                {therapist.acceptingNewPatients ? "Open" : "Closed"}
              </span>
            </p>
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Available slots</CardTitle>
              <CardDescription>
                Times shown in {patientTimezone}. Select a visit type and slot
                to confirm.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <BookingFlow
                therapistId={therapist._id as Id<"therapists">}
                patientTimezone={patientTimezone}
                therapistTimezone={therapist.timezone ?? "America/New_York"}
                clerkUserId={userId}
                targetPatientId={activePatientId ?? undefined}
                source={source}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Request help now</CardTitle>
              <CardDescription>
                Placeholder booking action now; wired to create real
                appointments in the next block.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form
                action={recordTherapistBookingSelection}
                className="grid gap-2"
              >
                <input type="hidden" name="therapistId" value={therapist._id} />
                <input
                  type="hidden"
                  name="source"
                  value={source ?? "booking_request_button"}
                />
                <Button type="submit" className="w-full">
                  <CalendarCheck className="mr-2 size-4" aria-hidden="true" />
                  Request this appointment
                </Button>
              </form>
              <p className="text-xs text-muted-foreground">
                In production, this button will post a request and reserve a
                session slot.
              </p>
              <Button asChild variant="outline" className="w-full">
                <Link href={`/patient/find-care/${therapist._id}`}>
                  <UserRound className="mr-2 size-4" aria-hidden="true" />
                  Return to profile
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
