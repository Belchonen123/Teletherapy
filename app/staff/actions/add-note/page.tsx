import { currentUser } from "@clerk/nextjs/server";
import { ArrowLeft, FileText, NotebookPen, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

function formatDate(value?: number | null) {
  return value ? new Date(value).toLocaleDateString() : "No session yet";
}

export default async function AddPatientNoteActionPage() {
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
      limit: 20,
    },
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2">
              Staff action
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Add patient note
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Pick an assigned patient, open their chart, or continue an
              unsigned note from the notes queue.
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
              <Link href="/staff/notes">
                <NotebookPen className="size-4" aria-hidden="true" />
                Notes queue
              </Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-5" aria-hidden="true" />
              Select a patient
            </CardTitle>
          </CardHeader>
          <CardContent>
            {patients.length ? (
              <div className="space-y-3">
                {patients.map((patient) => (
                  <div
                    key={patient.patientId}
                    className="flex flex-col gap-3 rounded-md border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        {patient.patientDisplayName}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Last session: {formatDate(patient.lastSessionAt)} - Next
                        session: {formatDate(patient.nextSessionAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/patients/${patient.patientId}`}>
                          View chart
                        </Link>
                      </Button>
                      <Button asChild size="sm">
                        <Link href="/staff/notes">
                          <FileText className="size-4" aria-hidden="true" />
                          Open notes
                        </Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
                No assigned patients yet. Use matching or the patient directory
                first, then return here to document care.
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
