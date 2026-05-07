import { CalendarCheck, Link2, MoveRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

const sectionCopy = [
  "Clinical approach",
  "Credentials and licensing",
  "Therapies and modalities",
  "Languages and insurance fit",
];

function listToText(values: string[]) {
  return values.length ? values.join(", ") : "Not specified";
}

export default async function TherapistProfilePage({
  params,
}: {
  params: Promise<{ therapistId: string }>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { therapistId } = await params;
  const therapist = await getConvexServerClient().query(
    api.therapists.getPublicProfile,
    { therapistId: therapistId as Id<"therapists"> },
  );

  if (!therapist) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-center text-sm text-muted-foreground sm:px-6">
        Therapist profile not found.
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <Badge className="mb-3 bg-accent text-accent-foreground">
                Therapist profile
              </Badge>
              <h1 className="text-3xl font-semibold tracking-tight">
                {therapist.displayName}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                {therapist.shortBio || "Therapist profile details."}
              </p>
            </div>
            <Button asChild>
              <Link
                href={`/patient/book/${therapist._id}`}
                className="shrink-0"
              >
                <CalendarCheck className="mr-2 size-4" aria-hidden="true" />
                Book with this therapist
                <MoveRight className="ml-2 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            License states: {listToText(therapist.licenseStates)}
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{sectionCopy[0]}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {therapist.treatmentApproach || "Not provided yet."}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{sectionCopy[1]}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>
                {therapist.credentials || "Clinical credentials not listed."}
              </p>
              <p className="mt-2">
                Availability: {therapist.availabilityMode || "Not specified"}
              </p>
              <p className="mt-2">
                New patient intake:{" "}
                {therapist.acceptingNewPatients ? "open" : "closed"}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{sectionCopy[2]}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>Specialties: {listToText(therapist.specialties)}</p>
              <p className="mt-2">
                Modalities: {listToText(therapist.modalities)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{sectionCopy[3]}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>Languages: {listToText(therapist.languages)}</p>
              <p className="mt-2">
                Insurance accepted: {listToText(therapist.acceptedInsurance)}
              </p>
            </CardContent>
          </Card>
        </div>

        {therapist.videoIntroductionUrl ? (
          <Card>
            <CardHeader>
              <CardTitle>Video introduction</CardTitle>
            </CardHeader>
            <CardContent>
              <a
                href={therapist.videoIntroductionUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 text-sm text-primary"
              >
                Open introduction video
                <Link2 className="size-4" aria-hidden="true" />
              </a>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Full biography</CardTitle>
          </CardHeader>
          <CardContent className="prose prose-sm max-w-none text-sm text-muted-foreground">
            <p>{therapist.bio || "Bio not provided yet."}</p>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
