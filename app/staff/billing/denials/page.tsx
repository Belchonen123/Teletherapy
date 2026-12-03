import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, BarChart3, FileText, Sparkles } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

function fmtDate(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

export default async function StaffDenialsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [denials, trends] = await Promise.all([
    convex.query(api.denials.listDeniedClaims, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
    convex.query(api.denials.denialTrendsByPayer, {
      actorClerkUserId: user.id,
      days: 30,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Denial management
            </h1>
            <p className="text-sm text-muted-foreground">
              Review denied claims, draft appeals, and track recovery outcomes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/appeals">Appeals</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/era">ERA</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Back</Link>
            </Button>
          </div>
        </div>

        <Card className="p-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4" aria-hidden="true" />
            <p className="text-sm font-semibold">
              30-day denial categories (by payer)
            </p>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            This is a starter view for contract renegotiation evidence. We’ll
            expand into trend reports per payer.
          </p>
          <pre className="mt-3 max-h-56 overflow-auto rounded-md bg-muted/30 p-3 text-xs">
            {JSON.stringify(trends?.byPayer ?? {}, null, 2)}
          </pre>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="size-4 text-amber-600"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold">Denied claims</p>
          </div>

          <div className="mt-4 space-y-2">
            {denials.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No denied claims found.
              </p>
            ) : (
              denials.map((d) => (
                <div key={d.claimId} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{d.denialCategory}</Badge>
                    <Badge variant="outline">
                      {d.payerName ?? "Unknown payer"}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      DOS {fmtDate(d.dateOfServiceUtcMs)} | Aging {d.agingDays}d
                    </span>
                  </div>
                  <p className="mt-2 text-sm">
                    <span className="font-medium">{d.patientDisplayName}</span>{" "}
                    <span className="text-muted-foreground">
                      · ${((d.amountCents ?? 0) / 100).toFixed(2)}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {d.denialReasonText ?? "Denied."}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/staff/billing/claims/${d.claimId}`}>
                        View claim
                      </Link>
                    </Button>
                    <Button asChild size="sm">
                      <Link href={`/staff/billing/denials/${d.claimId}`}>
                        <FileText className="mr-2 size-4" aria-hidden="true" />
                        Open
                      </Link>
                    </Button>
                    <Badge
                      variant="outline"
                      className="inline-flex items-center gap-1"
                    >
                      <Sparkles className="size-3" aria-hidden="true" />
                      AI appeal draft available
                    </Badge>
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
