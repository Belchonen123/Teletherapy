import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

function formatWhen(ms?: number | null) {
  if (!ms) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export default async function StaffClaimsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const claims = await convex.query(api.claims.listClaimsForStaff, {
    actorClerkUserId: user.id,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Claims</h1>
            <p className="text-sm text-muted-foreground">
              837P generation + 277CA acknowledgments are currently mocked
              (Office Ally placeholder).
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to dashboard</Link>
          </Button>
        </div>

        <Card className="p-4">
          {claims.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              No claims submitted yet.
            </div>
          ) : (
            <div className="space-y-3">
              {claims.map((c) => {
                const statusIcon =
                  c.status.includes("rejected") || c.status === "denied"
                    ? { Icon: XCircle, variant: "destructive" as const }
                    : c.status.includes("accepted") || c.status === "paid"
                      ? { Icon: CheckCircle2, variant: "outline" as const }
                      : { Icon: ShieldAlert, variant: "secondary" as const };
                const Icon = statusIcon.Icon;
                return (
                  <div key={c._id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusIcon.variant}>
                        <Icon
                          className="mr-1 inline-block size-3"
                          aria-hidden="true"
                        />
                        {c.status.replaceAll("_", " ")}
                      </Badge>
                      <Badge variant="outline">{c.clearinghouse}</Badge>
                      <span className="text-xs text-muted-foreground">
                        Submitted: {formatWhen(c.submittedAt ?? null)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        DOS-&gt;Submit: {c.daysFromDosToSubmission ?? "—"} days
                      </span>
                    </div>
                    {c.rejectionReason ? (
                      <p className="mt-2 text-sm text-destructive">
                        {c.rejectionReason}
                      </p>
                    ) : null}
                    <p className="mt-2 text-xs text-muted-foreground">
                      Charges: {c.chargeIds.length} | External:{" "}
                      {c.externalClaimId ?? "—"}
                    </p>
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
