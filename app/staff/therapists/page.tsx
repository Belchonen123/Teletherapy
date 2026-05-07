import { CalendarPlus, ListChecks, Search } from "lucide-react";
import Link from "next/link";

import { AddTherapistDialog } from "@/components/staff/add-therapist-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

type ManagementRow = {
  _id: string;
  displayName: string;
  email: string;
  status: "active" | "inactive";
  specialties: string[];
  acceptedInsurance: string[];
  medicaidEnrollmentStatus: "enrolled" | "pending" | "not_enrolled" | "unknown";
  npiNumber?: string;
  pendingBioStatus: "none" | "pending" | "approved" | "rejected";
  pendingBioSubmittedAt?: number;
};

type PendingRow = {
  _id: string;
  displayName: string;
  email?: string;
  pendingBioSubmittedAt?: number;
};

function textList(values: string[]) {
  return values.length ? values.slice(0, 3).join(", ") : "Not specified";
}

function formatDate(value?: number) {
  return value ? new Date(value).toLocaleDateString() : "-";
}

export default async function StaffTherapistsPage() {
  const { role, clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const convex = getConvexServerClient();
  const [therapists, pendingReviews] = await Promise.all([
    convex.query(api.therapists.listForManagement, {
      actorClerkUserId: clerkUserId,
    }),
    role === "admin"
      ? convex.query(api.therapists.listPendingBioChanges, {
          actorClerkUserId: clerkUserId,
        })
      : Promise.resolve([] as PendingRow[]),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div>
          <Badge className="mb-3" variant="secondary">
            Staff therapist directory
          </Badge>
          <h1 className="text-3xl font-semibold tracking-normal">
            Manage therapist profiles
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Your effective role is <strong>{role}</strong>. Therapists can
            maintain their bio and availability fields; admins review
            compliance-related and credential changes.
          </p>
        </div>

        {pendingReviews.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ListChecks className="size-4" aria-hidden="true" />
                Pending profile reviews
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {pendingReviews.map((row) => (
                  <div
                    key={row._id}
                    className="flex flex-col justify-between gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center"
                  >
                    <div className="text-sm">
                      <p className="font-medium">{row.displayName}</p>
                      <p className="text-muted-foreground">
                        {row.email ?? "No email"} - Submitted{" "}
                        {formatDate(row.pendingBioSubmittedAt)}
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link
                        href={`/staff/therapists/profile?therapistId=${row._id}`}
                      >
                        Review now
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>Therapist directory</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <AddTherapistDialog canCreate={role === "admin" || role === "supervisor"} />
                <Button asChild variant="outline">
                  <Link href="/patient/find-care">
                    <Search className="mr-2 size-4" aria-hidden="true" />
                    Browse patient directory
                  </Link>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {therapists.length === 0 ? (
              <p className="rounded-md border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                No therapists found for this role.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-sm">
                  <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-3 pr-4 font-medium">Therapist</th>
                      <th className="px-4 py-3 font-medium">Specialties</th>
                      <th className="px-4 py-3 font-medium">Insurance</th>
                      <th className="px-4 py-3 font-medium">Compliance</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(therapists as ManagementRow[]).map((therapist) => (
                      <tr
                        key={therapist._id}
                        className="border-b border-border/70"
                      >
                        <td className="py-4 pr-4">
                          <p className="font-medium">{therapist.displayName}</p>
                          <p className="text-xs text-muted-foreground">
                            {therapist.email} - {therapist.status}
                          </p>
                          {therapist.npiNumber ? (
                            <p className="text-xs text-muted-foreground">
                              NPI {therapist.npiNumber}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {textList(therapist.specialties)}
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {textList(therapist.acceptedInsurance)}
                        </td>
                        <td className="px-4 py-4">
                          <div className="space-y-1">
                            <p className="text-muted-foreground">
                              Medicaid:
                              <span className="ml-1 text-foreground capitalize">
                                {therapist.medicaidEnrollmentStatus.replace(
                                  "_",
                                  " ",
                                )}
                              </span>
                            </p>
                            <p>
                              {therapist.pendingBioStatus === "pending" ? (
                                <Badge variant="destructive">
                                  Pending review
                                </Badge>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="capitalize"
                                >
                                  {therapist.pendingBioStatus}
                                </Badge>
                              )}
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/staff/therapists/profile?therapistId=${therapist._id}`}
                            >
                              <CalendarPlus
                                className="mr-2 size-4"
                                aria-hidden="true"
                              />
                              Open profile
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
