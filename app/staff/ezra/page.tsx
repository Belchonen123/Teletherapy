import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ClipboardCheck,
  FileWarning,
  ShieldCheck,
} from "lucide-react";

import {
  runEzraAuthorizationReview,
  runEzraEligibilityReview,
} from "@/app/actions/ezra";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export default async function StaffEzraPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [failures, authAlerts] = await Promise.all([
    convex.query(api.eligibility.listRecentFailuresForStaff, {
      actorClerkUserId: user.id,
      days: 7,
    }),
    convex.query(api.authorizations.listBurnDownAlertsForStaff, {
      actorClerkUserId: user.id,
      days: 14,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Ezra coverage worker
            </h1>
            <p className="text-sm text-muted-foreground">
              Sandbox eligibility and authorization review. Coverage blockers
              route to Agent Inbox for staff follow-up.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/agent-inbox">Agent Inbox</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing">Billing</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <ShieldCheck className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">
                  Run sandbox eligibility
                </h2>
                <p className="text-xs text-muted-foreground">
                  Uses the existing mock clearinghouse path and writes Ezra
                  action logs.
                </p>
              </div>
            </div>
            <form action={runEzraEligibilityReview} className="space-y-3">
              <input
                name="patientId"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                placeholder="patientId"
                required
              />
              <div className="flex flex-wrap gap-2">
                <select
                  name="scenario"
                  className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue="auto"
                >
                  <option value="auto">auto</option>
                  <option value="covered">covered</option>
                  <option value="denied_member_not_found">
                    denied member
                  </option>
                  <option value="denied_plan_terminated">
                    plan terminated
                  </option>
                  <option value="prior_auth_required">
                    prior auth required
                  </option>
                  <option value="secondary_only">secondary only</option>
                  <option value="error">clearinghouse error</option>
                </select>
                <Button type="submit" size="sm">
                  <ClipboardCheck
                    className="mr-2 size-4"
                    aria-hidden="true"
                  />
                  Review
                </Button>
              </div>
            </form>
          </Card>

          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <FileWarning className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">
                  Review authorization coverage
                </h2>
                <p className="text-xs text-muted-foreground">
                  Checks active authorization status and escalates low unit,
                  expired, or missing authorization risk.
                </p>
              </div>
            </div>
            <form action={runEzraAuthorizationReview} className="space-y-3">
              <input
                name="patientId"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                placeholder="patientId"
                required
              />
              <div className="flex flex-wrap gap-2">
                <select
                  name="serviceType"
                  className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue="individual"
                >
                  <option value="initial">initial</option>
                  <option value="individual">individual</option>
                  <option value="family">family</option>
                  <option value="group">group</option>
                </select>
                <Button type="submit" size="sm">
                  <ClipboardCheck
                    className="mr-2 size-4"
                    aria-hidden="true"
                  />
                  Review
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              Recent eligibility blockers
            </h2>
            <Badge variant="secondary">{failures.length}</Badge>
          </div>
          {failures.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No recent eligibility blockers.
            </p>
          ) : (
            <div className="space-y-3">
              {failures.map((row) => (
                <div
                  key={row._id}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle
                        className="size-4 text-amber-600"
                        aria-hidden="true"
                      />
                      <Badge variant="secondary">
                        {row.status.replaceAll("_", " ")}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatWhen(row.checkedAt)}
                      </span>
                    </div>
                    <p className="text-sm">
                      {row.reasonText ?? "Coverage needs review."}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/staff/patients/${row.patientId}`}>
                      Open patient
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              Authorization burn-down risk
            </h2>
            <Badge variant="secondary">{authAlerts.length}</Badge>
          </div>
          {authAlerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No authorization burn-down alerts.
            </p>
          ) : (
            <div className="space-y-3">
              {authAlerts.map((row) => (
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
                      <Badge variant="outline">{row.payerName}</Badge>
                      <Badge variant="secondary">
                        {row.unitsRemaining}/{row.unitsAuthorized} units
                      </Badge>
                      {row.daysToExpiration <= 14 ? (
                        <Badge variant="secondary">
                          expires in {row.daysToExpiration}d
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {row.patientDisplayName} | {row.serviceTypes.join(", ")}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/staff/patients/${row.patientId}`}>
                      Open patient
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
