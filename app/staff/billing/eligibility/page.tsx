import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export default async function StaffEligibilityPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const failures = await convex.query(
    api.eligibility.listRecentFailuresForStaff,
    {
      actorClerkUserId: user.id,
      days: 7,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Eligibility checks
            </h1>
            <p className="text-sm text-muted-foreground">
              Recent eligibility failures and warnings (last 7 days).
              Placeholder clearinghouse is currently enabled.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to dashboard</Link>
          </Button>
        </div>

        <Card className="p-4">
          {failures.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              No recent eligibility failures.
            </div>
          ) : (
            <div className="space-y-3">
              {failures.map((row) => {
                const severity =
                  row.status === "error"
                    ? { icon: ShieldAlert, badge: "destructive" as const }
                    : { icon: AlertTriangle, badge: "secondary" as const };
                const Icon = severity.icon;
                return (
                  <div
                    key={row._id}
                    className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Icon className="size-4" aria-hidden="true" />
                        <Badge variant={severity.badge}>
                          {row.status.replaceAll("_", " ")}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          <Clock
                            className="mr-1 inline-block size-3"
                            aria-hidden="true"
                          />
                          {formatWhen(row.checkedAt)}
                        </span>
                        {row.coverageEndDateIso ? (
                          <Badge variant="outline">
                            Coverage ended: {row.coverageEndDateIso}
                          </Badge>
                        ) : null}
                        {row.medicaidRedeterminationDateIso ? (
                          <Badge variant="outline">
                            Medicaid redetermination:{" "}
                            {row.medicaidRedeterminationDateIso}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-sm">
                        {row.reasonText ??
                          "Eligibility returned a non-covered result."}
                      </p>
                      {row.nextSteps.length ? (
                        <ul className="ml-4 list-disc text-xs text-muted-foreground">
                          {row.nextSteps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end sm:justify-start">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/patients/${row.patientId}`}>
                          Open patient
                        </Link>
                      </Button>
                      {row.appointmentId ? (
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/staff/appointments/${row.appointmentId}/edit`}
                          >
                            Edit appointment
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
