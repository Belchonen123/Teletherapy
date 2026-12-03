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
  const alerts = await convex.query(
    api.authorizations.listBurnDownAlertsForStaff,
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
              Burn-down alerts surface low units and re-authorization risk.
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
          {alerts.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              No active authorizations are under 20% units remaining or
              expiring in the next 14 days.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 size-4 text-amber-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-medium">
                      {alerts.length} authorization alert
                      {alerts.length === 1 ? "" : "s"} need review
                    </p>
                    <p className="text-xs text-amber-900">
                      Prioritize low remaining units before approving more
                      charges against these authorizations.
                    </p>
                  </div>
                </div>
              </div>

              {alerts.map((row) => (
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
                      {row.reasons.lowUnits ? (
                        <Badge variant="secondary">
                          {Math.round(row.remainingPercent * 100)}% units left
                        </Badge>
                      ) : null}
                      {row.reasons.expiringSoon ? (
                        <Badge variant="secondary">
                          Expires in {row.daysToExpiration}d
                        </Badge>
                      ) : null}
                      <Badge variant="outline">{row.payerName}</Badge>
                      <span className="text-xs font-medium">
                        {row.patientDisplayName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        <CalendarClock
                          className="mr-1 inline-block size-3"
                          aria-hidden="true"
                        />
                        {row.startDateIso} - {row.endDateIso}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Service types: {row.serviceTypes.join(", ")} | Units
                      remaining: {row.unitsRemaining}/{row.unitsAuthorized} |
                      Reserved: {row.unitsReserved}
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
