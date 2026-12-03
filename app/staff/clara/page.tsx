import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import {
  Calculator,
  FileCheck2,
  Files,
  ShieldAlert,
} from "lucide-react";

import {
  calculateClaraPatientResponsibility,
  groupClaraBatchReadyCharges,
  prepareClaraClaimFromNote,
} from "@/app/actions/clara";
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

export default async function StaffClaraPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const devRole = await getDevRoleOverride();
  const activity = await getConvexServerClient().query(
    api.clara.listRecentClaraActivity,
    {
      actorClerkUserId: user.id,
      devRole,
      limit: 12,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Clara billing worker
            </h1>
            <p className="text-sm text-muted-foreground">
              Signed-note charge creation, clean-claim scrub, batch grouping,
              sandbox claim tracking, and patient balance review.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing">Billing</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/agent-inbox">Agent Inbox</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <FileCheck2 className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">
                  Build from signed note
                </h2>
                <p className="text-xs text-muted-foreground">
                  Creates or reuses a draft charge, runs scrub rules, and
                  escalates blockers.
                </p>
              </div>
            </div>
            <form action={prepareClaraClaimFromNote} className="space-y-3">
              <label className="grid gap-1 text-sm">
                <Label>Note ID</Label>
                <Input name="noteId" placeholder="notes id" required />
              </label>
              <label className="grid gap-1 text-sm">
                <Label>Payer</Label>
                <Input name="payerName" placeholder="NY Medicaid" />
              </label>
              <Button type="submit" className="w-full">
                Prepare claim
              </Button>
            </form>
          </Card>

          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <Files className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Group batch-ready</h2>
                <p className="text-xs text-muted-foreground">
                  Reviews approved charges and returns a scrub-clean batch for
                  staff submission.
                </p>
              </div>
            </div>
            <form action={groupClaraBatchReadyCharges} className="space-y-3">
              <label className="grid gap-1 text-sm">
                <Label>Payer</Label>
                <Input name="payerName" placeholder="NY Medicaid" />
              </label>
              <label className="grid gap-1 text-sm">
                <Label>Limit</Label>
                <Input name="limit" type="number" min={1} max={50} defaultValue={25} />
              </label>
              <Button type="submit" className="w-full">
                Review batch
              </Button>
            </form>
          </Card>

          <Card className="p-4">
            <div className="mb-4 flex items-start gap-3">
              <Calculator className="mt-1 size-5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">
                  Patient responsibility
                </h2>
                <p className="text-xs text-muted-foreground">
                  Calculates patient balance from charge, payment, and write-off
                  fields.
                </p>
              </div>
            </div>
            <form
              action={calculateClaraPatientResponsibility}
              className="space-y-3"
            >
              <label className="grid gap-1 text-sm">
                <Label>Charge ID</Label>
                <Input name="chargeId" placeholder="charges id" required />
              </label>
              <Button type="submit" className="w-full">
                Calculate
              </Button>
            </form>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Recent Clara actions</h2>
              <Badge variant="secondary">{activity.actions.length}</Badge>
            </div>
            {activity.actions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No Clara actions yet.
              </p>
            ) : (
              <div className="space-y-3">
                {activity.actions.map((action) => (
                  <div key={action._id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{action.outcome}</Badge>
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
                        <ShieldAlert className="size-4" aria-hidden="true" />
                        Escalated to Agent Inbox
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Recent scrub runs</h2>
              <Badge variant="secondary">{activity.scrubRuns.length}</Badge>
            </div>
            {activity.scrubRuns.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No billing scrub runs yet.
              </p>
            ) : (
              <div className="space-y-3">
                {activity.scrubRuns.map((run) => (
                  <div key={run._id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={run.blockerCount ? "destructive" : "secondary"}>
                        {run.blockerCount} blockers
                      </Badge>
                      <Badge variant="outline">{run.warningCount} warnings</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatWhen(run.createdAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm">
                      {run.payerName ?? "Unknown payer"} · {run.chargeIds.length} charge
                      {run.chargeIds.length === 1 ? "" : "s"}
                    </p>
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
