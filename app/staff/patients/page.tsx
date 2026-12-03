import {
  ArrowLeft,
  CalendarClock,
  FileText,
  Search,
  Users,
} from "lucide-react";
import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

function formatDate(value?: number | null) {
  return value ? new Date(value).toLocaleDateString() : "Not scheduled";
}

export default async function StaffPatientsIndexPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const patients = await getConvexServerClient().query(
    api.therapistPatients.getPanelForTherapist,
    {
      actorClerkUserId: user.id,
      devRole,
      limit: 50,
    },
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2 capitalize">
              {role} patient panel
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              My patients
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Patients assigned to this therapist or seen in this
              therapist&rsquo;s visit history. Open a chart, review sessions, or
              continue clinical documentation.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/matching">
                <Search className="size-4" aria-hidden="true" />
                Matching
              </Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-5" aria-hidden="true" />
              Active panel
            </CardTitle>
          </CardHeader>
          <CardContent>
            {patients.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-3 pr-4 font-medium">Patient</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Last session</th>
                      <th className="px-4 py-3 font-medium">Next session</th>
                      <th className="px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patients.map((patient) => (
                      <tr
                        key={patient.patientId}
                        className="border-b border-border/70"
                      >
                        <td className="py-4 pr-4">
                          <p className="font-medium">
                            {patient.patientDisplayName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {patient.panelSource === "assigned"
                              ? "Assigned patient profile"
                              : `${patient.visitCount} visits with this therapist`}
                          </p>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant="secondary" className="capitalize">
                            {patient.patientStatus}
                          </Badge>
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {formatDate(patient.lastSessionAt)}
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {formatDate(patient.nextSessionAt)}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-2">
                            <Button asChild size="sm" variant="outline">
                              <Link
                                href={`/staff/patients/${patient.patientId}`}
                              >
                                View chart
                              </Link>
                            </Button>
                            <Button asChild size="sm" variant="outline">
                              <Link href="/staff/actions/add-note">
                                <FileText
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Note
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
                <div className="mb-2 flex items-center gap-2 font-medium text-foreground">
                  <CalendarClock className="size-4" aria-hidden="true" />
                  No patients assigned yet
                </div>
                Assign patients through matching, booking, or intake workflows;
                they will appear here once the therapist-patient assignment
                exists.
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
