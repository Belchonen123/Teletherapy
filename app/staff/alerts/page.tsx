import { currentUser } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { normalizeRole } from "@/lib/auth/roles";

function formatTs(ts: number) {
  return new Date(ts).toLocaleString();
}

export default async function StaffAlertsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role =
    (await getCurrentRole()) ?? normalizeRole(user.publicMetadata.role);
  await getDevRoleOverride(); // keep dev override consistent with other staff pages

  if (role !== "admin" && role !== "supervisor") redirect("/staff");

  const convex = getConvexServerClient();
  const alerts = await convex.query(api.crisis.listOpenAlerts, {
    actorClerkUserId: user.id,
    limit: 50,
  });
  const reports = await convex.query(
    api.mandatoryReports.listInitiatedForAlerts,
    { actorClerkUserId: user.id, limit: 25 },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className="size-5 text-destructive"
              aria-hidden="true"
            />
            <h1 className="text-lg font-semibold">Crisis Alerts</h1>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/staff">Back to dashboard</Link>
          </Button>
        </header>

        <Card>
          <CardHeader>
            <CardTitle>Recent alerts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!alerts.length ? (
              <p className="text-sm text-muted-foreground">
                No crisis alerts right now.
              </p>
            ) : (
              <div className="space-y-2">
                {alerts.map((a) => (
                  <div
                    key={String(a.alertId)}
                    className="rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="destructive">{a.category}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatTs(a.detectedAt)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Status: {a.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/staff/session/${String(a.appointmentId)}`}
                          >
                            Open session
                          </Link>
                        </Button>
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Context snippet (PHI):
                    </p>
                    <p className="mt-1 text-sm">{a.snippet}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mandatory reports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!reports.length ? (
              <p className="text-sm text-muted-foreground">
                No initiated mandatory reports.
              </p>
            ) : (
              <div className="space-y-2">
                {reports.map((r) => (
                  <div
                    key={String(r.reportId)}
                    className="rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                          {r.reportType.replaceAll("_", " ")}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatTs(r.createdAt)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          State: {r.state}
                        </span>
                      </div>
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href={`/staff/reports/mandatory/${String(r.reportId)}`}
                        >
                          Open
                        </Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
