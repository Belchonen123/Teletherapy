import { RefreshCw } from "lucide-react";

import { runReengagementNow } from "@/app/actions/reengagement";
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

export default async function StaffReengagementPage() {
  const { clerkUserId, role } = await requireRole(
    ["therapist", "supervisor", "admin"],
    "/account",
  );

  const [outreach, responses, metrics] = await Promise.all([
    getConvexServerClient().query(api.reengagement.listOutreachForStaff, {
      actorClerkUserId: clerkUserId,
      limit: 50,
    }),
    getConvexServerClient().query(api.reengagement.getOpenResponsesForStaff, {
      actorClerkUserId: clerkUserId,
      limit: 25,
    }),
    getConvexServerClient().query(api.reengagement.getCampaignMetrics, {
      actorClerkUserId: clerkUserId,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff tools
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Re-engagement
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Daily outreach to lapsed patients with active treatment plans.
              Messages avoid PHI and offer: schedule, switch therapists, or
              close the chart.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="capitalize">
              role: {role}
            </Badge>
            <form action={runReengagementNow}>
              <Button type="submit" variant="outline" size="sm">
                <RefreshCw className="mr-2 size-4" aria-hidden="true" />
                Run now
              </Button>
            </form>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Last 90 days</CardTitle>
              <CardDescription>
                Reactivation rate is the percent of unique contacted patients
                who replied.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">
                    Patients contacted
                  </div>
                  <div className="text-2xl font-semibold">
                    {metrics.uniquePatientsContacted}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">
                    Patients responded
                  </div>
                  <div className="text-2xl font-semibold">
                    {metrics.uniquePatientsResponded}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">
                    Replies to schedule
                  </div>
                  <div className="text-2xl font-semibold">
                    {metrics.respondedSchedule}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">
                    Reactivation rate
                  </div>
                  <div className="text-2xl font-semibold">
                    {(metrics.reactivationRate * 100).toFixed(1)}%
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent responses</CardTitle>
              <CardDescription>
                Inbound SMS replies from re-engagement outreach.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 pr-4 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Intent</th>
                      <th className="py-3 pl-4 font-medium">Received</th>
                    </tr>
                  </thead>
                  <tbody>
                    {responses.map((row) => (
                      <tr
                        key={row._id}
                        className="border-b border-border/70 align-top"
                      >
                        <td className="py-4 pr-4">
                          <div className="font-medium">
                            {row.clerkUserId ?? "Unknown"}
                          </div>
                          <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {row.responseBody ?? "Response recorded"}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant="secondary" className="capitalize">
                            {row.responseIntent ?? "unknown"}
                          </Badge>
                        </td>
                        <td className="py-4 pl-4 text-muted-foreground">
                          {row.respondedAt
                            ? new Date(row.respondedAt).toLocaleString()
                            : "-"}
                        </td>
                      </tr>
                    ))}
                    {responses.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="py-8 text-center text-muted-foreground"
                        >
                          No re-engagement responses yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Outreach history</CardTitle>
              <CardDescription>
                Most recent outreach attempts across channels and stages.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 pr-4 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Stage</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="py-3 pl-4 font-medium">Sent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outreach.map((row) => (
                      <tr
                        key={row._id}
                        className="border-b border-border/70 align-top"
                      >
                        <td className="py-4 pr-4 font-mono text-xs text-muted-foreground">
                          {row.clerkUserId ?? "Unknown"}
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant="outline">{row.stage}</Badge>
                        </td>
                        <td className="px-4 py-4">
                          <Badge
                            variant={
                              row.status === "failed"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {row.status}
                          </Badge>
                        </td>
                        <td className="py-4 pl-4 text-muted-foreground">
                          {row.sentAt
                            ? new Date(row.sentAt).toLocaleString()
                            : "-"}
                        </td>
                      </tr>
                    ))}
                    {outreach.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-8 text-center text-muted-foreground"
                        >
                          No re-engagement outreach has been sent yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
