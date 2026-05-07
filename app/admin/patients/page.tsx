import { ClipboardList } from "lucide-react";
import Link from "next/link";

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
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export default async function AdminPatientsPage() {
  await requireRole("admin");

  const patients = await getConvexServerClient().query(
    api.screenings.listPatients,
  );

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-6xl space-y-6">
        <div>
          <Badge variant="secondary" className="mb-3">
            Admin only
          </Badge>
          <h1 className="text-3xl font-semibold tracking-normal">
            Patient charts
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Open a chart to assign re-screenings and review PHQ-9 and GAD-7
            trends over time.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Patients</CardTitle>
            <CardDescription>
              Intake patients and active patients with screening history.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Patient</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Clerk ID</th>
                    <th className="py-3 pl-4 font-medium">Chart</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((patient) => (
                    <tr key={patient._id} className="border-b border-border/70">
                      <td className="py-4 pr-4 font-medium">
                        {patient.displayName}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant="secondary" className="capitalize">
                          {patient.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-muted-foreground">
                        {patient.clerkUserId ?? "Not linked"}
                      </td>
                      <td className="py-4 pl-4">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/admin/patients/${patient._id}`}>
                            <ClipboardList
                              className="size-4"
                              aria-hidden="true"
                            />
                            Open chart
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {patients.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-8 text-center text-muted-foreground"
                      >
                        No patient records yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
