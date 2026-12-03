import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, FileStack, RefreshCw, TrendingUp } from "lucide-react";

import { reviewDinaAgingAr, reviewDinaDeniedClaim } from "@/app/actions/dina";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export default async function StaffDinaPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const devRole = await getDevRoleOverride();
  const convex = getConvexServerClient();
  const [activity, denials] = await Promise.all([
    convex.query(api.dina.listRecentDinaActivity, {
      actorClerkUserId: user.id,
      devRole,
      limit: 12,
    }),
    convex.query(api.denials.listDeniedClaims, {
      actorClerkUserId: user.id,
      limit: 8,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Dina denial recovery worker
            </h1>
            <p className="text-sm text-muted-foreground">
              Denial classification, evidence packets, appeal work items, AR
              follow-up, and payer playbook drafts.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/denials">Denials</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/appeals">Appeals</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/agent-inbox">Agent Inbox</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <FileStack className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Review denied claim</h2>
                <p className="text-xs text-muted-foreground">
                  Classifies denial metadata, assembles evidence, creates an
                  appeal work item, and escalates risky recovery choices.
                </p>
              </div>
            </div>
            <form action={reviewDinaDeniedClaim} className="space-y-3">
              <label className="grid gap-1 text-sm">
                <Label>Claim ID</Label>
                <Input name="claimId" placeholder="claims id" required />
              </label>
              <Button type="submit" className="w-full">
                Review denial
              </Button>
            </form>
          </Card>

          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <TrendingUp className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Review aging AR</h2>
                <p className="text-xs text-muted-foreground">
                  Finds old open claims and routes timely follow-up items into
                  Agent Inbox.
                </p>
              </div>
            </div>
            <form action={reviewDinaAgingAr} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <label className="grid gap-1 text-sm">
                <Label>Minimum days</Label>
                <Input name="minDaysInAr" type="number" min={1} defaultValue={60} />
              </label>
              <label className="grid gap-1 text-sm">
                <Label>Limit</Label>
                <Input name="limit" type="number" min={1} max={50} defaultValue={25} />
              </label>
              <Button type="submit" className="self-end">
                <RefreshCw className="mr-2 size-4" aria-hidden="true" />
                Review
              </Button>
            </form>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Recent denied claims</h2>
              <Badge variant="secondary">{denials.length}</Badge>
            </div>
            {denials.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No denied claims found.
              </p>
            ) : (
              <div className="space-y-3">
                {denials.map((denial) => (
                  <div key={String(denial.claimId)} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{denial.denialCategory}</Badge>
                      <Badge variant="outline">{denial.payerName ?? "Unknown payer"}</Badge>
                      <span className="text-xs text-muted-foreground">
                        Aging {denial.agingDays}d
                      </span>
                    </div>
                    <p className="mt-2 text-sm">{denial.patientDisplayName}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {denial.denialReasonText ?? "Denied."}
                    </p>
                    <form action={reviewDinaDeniedClaim} className="mt-3">
                      <input type="hidden" name="claimId" value={String(denial.claimId)} />
                      <Button type="submit" size="sm" variant="outline">
                        Review with Dina
                      </Button>
                    </form>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Recent Dina actions</h2>
              <Badge variant="secondary">{activity.actions.length}</Badge>
            </div>
            {activity.actions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No Dina actions yet.
              </p>
            ) : (
              <div className="space-y-3">
                {activity.actions.map((action) => (
                  <div key={action._id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={action.outcome === "escalated" ? "destructive" : "secondary"}>
                        {action.outcome}
                      </Badge>
                      <Badge variant="outline">{action.actionType}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatWhen(action.createdAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm">
                      {action.outputSummary ?? action.errorMessage ?? "Logged"}
                    </p>
                    {action.escalationId ? (
                      <div className="mt-2 flex items-center gap-2 text-xs text-amber-700">
                        <AlertTriangle className="size-4" aria-hidden="true" />
                        Routed to Agent Inbox
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </section>
    </main>
  );
}
