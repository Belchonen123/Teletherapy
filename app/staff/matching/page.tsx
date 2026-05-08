import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { CheckCircle2, Search } from "lucide-react";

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
import { getConvexServerClient } from "@/lib/convex-server";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { setTherapistMatchOverride } from "@/app/actions/matching-admin";

function getParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function withSelection(
  params: {
    patientSearch?: string;
    therapistSearch?: string;
    patientId?: string;
    therapistId?: string;
  },
  updates: Record<string, string | null | undefined>,
) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...updates })) {
    if (value) {
      next.set(key, value);
    }
  }

  return `/staff/matching?${next.toString()}`;
}

export default async function StaffMatchingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  await requireRole(["therapist", "supervisor", "admin"]);

  const params = await searchParams;
  const patientSearch = getParam(params.patientSearch) ?? "";
  const therapistSearch = getParam(params.therapistSearch) ?? "";
  const patientId = getParam(params.patientId) ?? "";
  const therapistId = getParam(params.therapistId) ?? "";
  const devRole = await getDevRoleOverride();
  const convex = getConvexServerClient();

  const [patients, therapists] = await Promise.all([
    convex.query(api.therapistPatients.searchForStaff, {
      actorClerkUserId: user.id,
      devRole,
      searchText: patientSearch,
      limit: 8,
    }),
    convex.query(api.therapists.listForDirectory, {
      searchText: therapistSearch,
      limit: 8,
    }),
  ]);

  const selectedPatient = patients.find(
    (patient) => String(patient.patientId) === patientId,
  );
  const selectedTherapist = therapists.find(
    (therapist) => String(therapist._id) === therapistId,
  );
  const selectionParams = {
    patientSearch,
    therapistSearch,
    patientId,
    therapistId,
  };

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff tools
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Matching override
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This sets a manual therapist suggestion that appears to the
              patient alongside AI-ranked matches.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to staff</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Suggest a therapist</CardTitle>
            <CardDescription>
              Search for a patient and therapist, then save the manual
              suggestion.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 lg:grid-cols-2">
              <form action="/staff/matching" className="space-y-3">
                <input type="hidden" name="therapistSearch" value={therapistSearch} />
                <input type="hidden" name="patientId" value={patientId} />
                <input type="hidden" name="therapistId" value={therapistId} />
                <Label htmlFor="patientSearch">Find patient</Label>
                <div className="flex gap-2">
                  <Input
                    id="patientSearch"
                    name="patientSearch"
                    defaultValue={patientSearch}
                    placeholder="Search by patient name or status"
                  />
                  <Button type="submit" variant="outline">
                    <Search className="size-4" aria-hidden="true" />
                    Search
                  </Button>
                </div>
                <div className="space-y-2">
                  {patients.map((patient) => {
                    const active = String(patient.patientId) === patientId;

                    return (
                      <div
                        key={patient.patientId}
                        className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium">
                            {patient.patientDisplayName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {patient.patientStatus} - {String(patient.patientId)}
                          </p>
                        </div>
                        <Button
                          asChild
                          size="sm"
                          variant={active ? "default" : "outline"}
                        >
                          <Link
                            href={withSelection(selectionParams, {
                              patientId: String(patient.patientId),
                            })}
                          >
                            {active ? (
                              <CheckCircle2
                                className="size-4"
                                aria-hidden="true"
                              />
                            ) : null}
                            Use patient
                          </Link>
                        </Button>
                      </div>
                    );
                  })}
                  {patients.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                      No patients found for this search.
                    </p>
                  ) : null}
                </div>
              </form>

              <form action="/staff/matching" className="space-y-3">
                <input type="hidden" name="patientSearch" value={patientSearch} />
                <input type="hidden" name="patientId" value={patientId} />
                <input type="hidden" name="therapistId" value={therapistId} />
                <Label htmlFor="therapistSearch">Find therapist</Label>
                <div className="flex gap-2">
                  <Input
                    id="therapistSearch"
                    name="therapistSearch"
                    defaultValue={therapistSearch}
                    placeholder="Search by therapist, specialty, or language"
                  />
                  <Button type="submit" variant="outline">
                    <Search className="size-4" aria-hidden="true" />
                    Search
                  </Button>
                </div>
                <div className="space-y-2">
                  {therapists.map((therapist) => {
                    const active = String(therapist._id) === therapistId;

                    return (
                      <div
                        key={therapist._id}
                        className="flex flex-col gap-2 rounded-md border border-border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium">
                            {therapist.displayName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[
                              therapist.credentials,
                              therapist.specialties.slice(0, 2).join(", "),
                            ]
                              .filter(Boolean)
                              .join(" - ") || "Therapist profile"}
                          </p>
                        </div>
                        <Button
                          asChild
                          size="sm"
                          variant={active ? "default" : "outline"}
                        >
                          <Link
                            href={withSelection(selectionParams, {
                              therapistId: String(therapist._id),
                            })}
                          >
                            {active ? (
                              <CheckCircle2
                                className="size-4"
                                aria-hidden="true"
                              />
                            ) : null}
                            Use therapist
                          </Link>
                        </Button>
                      </div>
                    );
                  })}
                  {therapists.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                      No therapists found for this search.
                    </p>
                  ) : null}
                </div>
              </form>
            </div>

            <form action={setTherapistMatchOverride} className="space-y-4">
              <div className="grid gap-3 rounded-md border border-border bg-muted/30 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    Selected patient
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    {selectedPatient?.patientDisplayName || patientId || "None selected"}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    Selected therapist
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    {selectedTherapist?.displayName || therapistId || "None selected"}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="patientId">Patient ID</Label>
                  <Input
                    id="patientId"
                    name="patientId"
                    value={patientId}
                    placeholder="patients/..."
                    readOnly
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="therapistId">Therapist ID</Label>
                  <Input
                    id="therapistId"
                    name="therapistId"
                    value={therapistId}
                    placeholder="therapists/..."
                    readOnly
                    required
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="reason">Reason (optional)</Label>
                <Textarea
                  id="reason"
                  name="reason"
                  rows={3}
                  placeholder="Why this therapist is a good fit..."
                />
              </div>
              <Button type="submit">Save override</Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
