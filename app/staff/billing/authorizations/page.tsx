import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, CalendarClock, CheckCircle2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default async function StaffAuthBillingPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const expiring = await convex.query(
    api.authorizations.listExpiringSoonForStaff,
    {
      actorClerkUserId: user.id,
      days: 14,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Prior authorizations
            </h1>
            <p className="text-sm text-muted-foreground">
              Re-authorization alerts surface 14 days before end date.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to dashboard</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/staff/billing/authorizations/bot">
              Authorization Bot
            </Link>
          </Button>
        </div>

        <Card className="p-4">
          {expiring.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              No authorizations expiring in the next 14 days.
            </div>
          ) : (
            <div className="space-y-3">
              {expiring.map((row) => (
                <div
                  key={row.authorizationId}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle
                        className="size-4 text-amber-600"
                        aria-hidden="true"
                      />
                      <Badge variant="secondary">
                        Expiring {row.endDateIso}
                      </Badge>
                      <Badge variant="outline">{row.payerName}</Badge>
                      <span className="text-xs text-muted-foreground">
                        <CalendarClock
                          className="mr-1 inline-block size-3"
                          aria-hidden="true"
                        />
                        {row.startDateIso} - {row.endDateIso}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Service types: {row.serviceTypes.join(", ")} | Units:{" "}
                      {row.authorizedUnits}
                    </p>
                    {row.authorizationNumber ? (
                      <p className="text-xs text-muted-foreground">
                        Auth #: {row.authorizationNumber}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/staff/patients/${row.patientId}`}>
                        Open patient
                      </Link>
                    </Button>
                    <Button asChild size="sm">
                      <Link
                        href={`/staff/patients/${row.patientId}/authorizations`}
                      >
                        Start re-auth
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
