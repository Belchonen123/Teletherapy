import { CalendarCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";

import { AddTherapistDialog } from "@/components/staff/add-therapist-dialog";
import { TherapistPhotoCropper } from "@/components/therapist-directory/therapist-photo-cropper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import {
  reviewTherapistDraft,
  setTherapistPhoto,
  submitTherapistDraft,
  updateTherapistComplianceProfile,
} from "@/app/actions/therapists";

function fieldList(values?: string[]) {
  return values && values.length > 0 ? values.join(", ") : "";
}

function asCommaText(values?: string[]) {
  return fieldList(values) || "";
}

export default async function StaffTherapistProfilePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { role, clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);

  const resolvedSearchParams = await searchParams;
  const targetTherapistId =
    typeof resolvedSearchParams.therapistId === "string"
      ? resolvedSearchParams.therapistId
      : undefined;
  const convex = getConvexServerClient();

  const therapist = await convex.query(api.therapists.getProfileForActor, {
    actorClerkUserId: clerkUserId,
    therapistId: targetTherapistId as Id<"therapists"> | undefined,
  });

  if (!therapist) {
    const me = await currentUser();
    const myEmail = me?.primaryEmailAddress?.emailAddress?.toLowerCase();
    const myName =
      [me?.firstName, me?.lastName].filter(Boolean).join(" ").trim() ||
      myEmail ||
      "";

    if (role === "therapist" && myEmail) {
      return (
        <main className="min-h-screen bg-background px-4 py-10 sm:px-6">
          <section className="mx-auto max-w-xl space-y-4 text-center">
            <h1 className="text-2xl font-semibold">Create your directory profile</h1>
            <p className="text-sm text-muted-foreground">
              Once created, patients can find you at{" "}
              <Link href="/patient/find-care" className="underline">
                /patient/find-care
              </Link>
              . You can edit bio, specialties, and availability afterward.
            </p>
            <div className="flex justify-center">
              <AddTherapistDialog
                canCreate
                lockedEmail={myEmail}
                triggerLabel="Create my profile"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Default name will be &ldquo;{myName}&rdquo; — you can change it in
              the form.
            </p>
          </section>
        </main>
      );
    }

    return (
      <main className="min-h-screen bg-background px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
        <p>Therapist profile is not available for this session.</p>
        <p className="mt-2">
          For staff accounts, open your profile via{" "}
          <Link href="/staff/therapists">Therapist Directory</Link>.
        </p>
      </main>
    );
  }

  const canEditCompliance = role === "admin";
  const canEditProfile =
    role === "admin" || therapist.clerkUserId === clerkUserId;
  const hasPending = therapist.pendingBioStatus === "pending";

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge className="mb-3" variant="secondary">
              Therapist profile
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              {therapist.displayName}
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Use this page to update therapist information and route profile
              updates through review flow.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/therapists">
              <CalendarCheck className="mr-2 size-4" aria-hidden="true" />
              All therapists
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Profile photo</CardTitle>
            <CardDescription>
              Cropped images keep cards visually consistent across the
              directory.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canEditProfile ? (
              <TherapistPhotoCropper
                therapistId={therapist._id}
                currentPhotoUrl={therapist.photoUrl ?? undefined}
                uploadPhotoAction={setTherapistPhoto}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                This profile photo is read-only from your role.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Public profile details</CardTitle>
            <CardDescription>
              Fields below send to pending review for therapist/supervisor
              roles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={submitTherapistDraft} className="space-y-4">
              <input type="hidden" name="therapistId" value={therapist._id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="shortBio">Short bio</Label>
                  <Textarea
                    id="shortBio"
                    name="shortBio"
                    defaultValue={therapist.shortBio ?? ""}
                    rows={3}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="treatmentApproach">Treatment approach</Label>
                  <Textarea
                    id="treatmentApproach"
                    name="treatmentApproach"
                    defaultValue={therapist.treatmentApproach ?? ""}
                    rows={3}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="credentials">Credentials</Label>
                  <Input
                    id="credentials"
                    name="credentials"
                    defaultValue={therapist.credentials ?? ""}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="availabilityMode">Availability mode</Label>
                  <Input
                    id="availabilityMode"
                    name="availabilityMode"
                    defaultValue={therapist.availabilityMode ?? ""}
                    placeholder="Weekdays, evenings, etc."
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="bio">Full bio</Label>
                <Textarea
                  id="bio"
                  name="bio"
                  defaultValue={therapist.bio ?? ""}
                  rows={4}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="specialties">
                    Specialties (comma separated)
                  </Label>
                  <Input
                    id="specialties"
                    name="specialties"
                    defaultValue={asCommaText(therapist.specialties ?? [])}
                    placeholder="Anxiety, Depression, CBT"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="modalities">
                    Modalities (comma separated)
                  </Label>
                  <Input
                    id="modalities"
                    name="modalities"
                    defaultValue={asCommaText(therapist.modalities ?? [])}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="languages">Languages (comma separated)</Label>
                  <Input
                    id="languages"
                    name="languages"
                    defaultValue={asCommaText(therapist.languages ?? [])}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="acceptedInsurance">
                    Accepted insurance (comma separated)
                  </Label>
                  <Input
                    id="acceptedInsurance"
                    name="acceptedInsurance"
                    defaultValue={asCommaText(
                      therapist.acceptedInsurance ?? [],
                    )}
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="videoIntroductionUrl">Video intro URL</Label>
                <Input
                  id="videoIntroductionUrl"
                  name="videoIntroductionUrl"
                  defaultValue={therapist.videoIntroductionUrl ?? ""}
                />
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="acceptingNewPatients"
                  defaultChecked={Boolean(therapist.acceptingNewPatients)}
                />
                Accepting new patients
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit">
                  {role === "admin"
                    ? "Save profile"
                    : "Submit profile for review"}
                </Button>
                {hasPending ? (
                  <Badge variant="destructive">Pending review</Badge>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>

        {canEditCompliance ? (
          <Card>
            <CardHeader>
              <CardTitle>Compliance and credential fields</CardTitle>
              <CardDescription>
                These fields are visible for charting and insurance processing.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                action={updateTherapistComplianceProfile}
                className="space-y-4"
              >
                <input type="hidden" name="therapistId" value={therapist._id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="licenseType">License type</Label>
                    <Input
                      id="licenseType"
                      name="licenseType"
                      defaultValue={therapist.licenseType ?? ""}
                      placeholder="LPC, LCSW, LMFT..."
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="licenseNumber">License number</Label>
                    <Input
                      id="licenseNumber"
                      name="licenseNumber"
                      defaultValue={therapist.licenseNumber ?? ""}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="npiNumber">NPI number</Label>
                    <Input
                      id="npiNumber"
                      name="npiNumber"
                      defaultValue={therapist.npiNumber ?? ""}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="licenseExpiration">
                      License expiration
                    </Label>
                    <Input
                      id="licenseExpiration"
                      name="licenseExpiration"
                      defaultValue={therapist.licenseExpiration ?? ""}
                      placeholder="YYYY-MM-DD"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="medicaidEnrollmentStatus">
                      Medicaid enrollment
                    </Label>
                    <select
                      id="medicaidEnrollmentStatus"
                      name="medicaidEnrollmentStatus"
                      defaultValue={
                        therapist.medicaidEnrollmentStatus ?? "unknown"
                      }
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="unknown">Unknown</option>
                      <option value="enrolled">Enrolled</option>
                      <option value="pending">Pending</option>
                      <option value="not_enrolled">Not enrolled</option>
                    </select>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="licenseStates">License states</Label>
                    <Input
                      id="licenseStates"
                      name="licenseStates"
                      defaultValue={asCommaText(therapist.licenseStates ?? [])}
                      placeholder="CA, NY, TX..."
                    />
                  </div>
                </div>
                <Button type="submit">Save compliance details</Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        {hasPending && role === "admin" && therapist.pendingBio ? (
          <Card>
            <CardHeader>
              <CardTitle>Admin review of pending changes</CardTitle>
              <CardDescription>
                The current draft from this therapist awaits approval before
                public publication.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Submitted by:{" "}
                  {therapist.pendingBio?.submittedByClerkUserId ?? "Unknown"}
                </p>
                <p>
                  Submitted at:{" "}
                  {new Date(
                    therapist.pendingBio?.submittedAt ?? 0,
                  ).toLocaleString()}
                </p>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <form action={reviewTherapistDraft} className="grid gap-2">
                  <input
                    type="hidden"
                    name="therapistId"
                    value={therapist._id}
                  />
                  <input type="hidden" name="action" value="approve" />
                  <Input
                    name="reviewNotes"
                    placeholder="Review notes (optional)"
                  />
                  <Button type="submit">Approve profile changes</Button>
                </form>
                <form action={reviewTherapistDraft} className="grid gap-2">
                  <input
                    type="hidden"
                    name="therapistId"
                    value={therapist._id}
                  />
                  <input type="hidden" name="action" value="reject" />
                  <Input
                    name="reviewNotes"
                    placeholder="Reason for rejection"
                  />
                  <Button type="submit" variant="destructive">
                    <XCircle className="mr-2 size-4" aria-hidden="true" />
                    Reject with reason
                  </Button>
                </form>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {canEditCompliance ? null : (
          <Card>
            <CardHeader>
              <CardTitle>Compliance snapshot</CardTitle>
              <CardDescription>
                Read-only credential and compliance values.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-2 text-sm text-muted-foreground">
                <div>
                  <dt className="font-medium text-foreground">License</dt>
                  <dd>
                    {therapist.licenseType ?? "-"} /{" "}
                    {therapist.licenseNumber ?? "-"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">NPI</dt>
                  <dd>{therapist.npiNumber ?? "-"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">Expiration</dt>
                  <dd>{therapist.licenseExpiration ?? "-"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">Medicaid</dt>
                  <dd className="capitalize">
                    {(therapist.medicaidEnrollmentStatus ?? "unknown").replace(
                      "_",
                      " ",
                    )}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
