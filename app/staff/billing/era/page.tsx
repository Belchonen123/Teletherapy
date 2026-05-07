import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileText } from "lucide-react";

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

export default async function StaffEraPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [unmatched, metrics] = await Promise.all([
    convex.query(api.era.listUnmatched, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
    convex.query(api.era.opsMetrics, { actorClerkUserId: user.id, days: 30 }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              ERA (835) processing
            </h1>
            <p className="text-sm text-muted-foreground">
              Imported ERAs auto-post payments to charges when claims can be
              matched. Unmatched items need manual review.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to dashboard</Link>
          </Button>
        </div>

        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline">
              30d volume: {metrics?.totalPayments ?? 0}
            </Badge>
            <Badge variant="outline">
              Unmatched: {metrics?.unmatched ?? 0}
            </Badge>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Daily summary email is controlled by
            `BILLING_DAILY_SUMMARY_TO_EMAIL` + `RESEND_API_KEY`.
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="size-4 text-amber-600"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold">Unmatched claim payments</p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            These could not be linked to a known claim. Confirm the
            clearinghouse claim ID and re-run posting when linked.
          </p>

          <div className="mt-4 space-y-2">
            {unmatched.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle2
                  className="size-4 text-emerald-600"
                  aria-hidden="true"
                />
                No unmatched ERAs.
              </div>
            ) : (
              unmatched.map((row) => (
                <div key={row._id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{row.status}</Badge>
                    <Badge variant="outline">
                      {row.payerName ?? "Unknown payer"}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatWhen(row.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Clearinghouse claim ID:{" "}
                    <span className="font-medium text-foreground">
                      {row.clearinghouseClaimId ?? "—"}
                    </span>
                  </p>
                  {row.matchNote ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.matchNote}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <FileText className="size-3" aria-hidden="true" />
                    Paid: ${(row.totalPaidCents / 100).toFixed(2)}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </section>
    </main>
  );
}
