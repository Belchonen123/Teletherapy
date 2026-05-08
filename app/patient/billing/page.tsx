import Link from "next/link";
import { DollarSign, CreditCard, ShieldCheck, FileImage } from "lucide-react";
import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function formatCoverageStatus(status: string) {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(timestamp?: number) {
  if (!timestamp) {
    return "Not confirmed";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(timestamp);
}

export default async function PatientBillingPage() {
  const { role } = await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const convex = getConvexServerClient();
  const balance = await convex.query(api.patientBilling.getBalanceForActor, {
    actorClerkUserId: userId,
  });
  const insuranceRecords =
    role === "patient"
      ? await convex.query(api.insurance.listMine, {
          actorClerkUserId: userId,
        })
      : [];

  const cents = balance?.balanceCents ?? 0;
  const sortedInsurance = [...insuranceRecords].sort((a, b) => {
    if (a.coverageOrder === b.coverageOrder) {
      return b.updatedAt - a.updatedAt;
    }

    return a.coverageOrder === "primary" ? -1 : 1;
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div>
          <Badge variant="secondary" className="mb-3">
            Billing
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Payments and statements
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Clear, plain-language billing. If something looks wrong, contact the
            clinic.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="size-5" aria-hidden="true" />
              Current balance
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p className="text-2xl font-semibold text-foreground">
              ${(cents / 100).toFixed(2)}
            </p>
            <p>
              This includes any coinsurance or patient responsibility created
              after payer processing.
            </p>
            <Button asChild disabled={cents <= 0}>
              <Link href="/account">
                <CreditCard className="mr-2 size-4" aria-hidden="true" />
                Pay now
              </Link>
            </Button>
            <p className="text-xs text-muted-foreground">
              Payment plans and one-click statement links are coming next;
              Stripe must be fully configured first.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="size-5" aria-hidden="true" />
                  Insurance
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Coverage details used for eligibility checks, authorizations,
                  and claims.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/patient/insurance">Update insurance</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {sortedInsurance.length > 0 ? (
              <div className="grid gap-3">
                {sortedInsurance.map((record) => (
                  <div
                    key={record._id}
                    className="rounded-md border border-border bg-background p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="capitalize">
                            {record.coverageOrder}
                          </Badge>
                          <Badge variant="outline">
                            {formatCoverageStatus(record.coverageStatus)}
                          </Badge>
                          {record.confirmedAt ? (
                            <Badge>Confirmed</Badge>
                          ) : (
                            <Badge variant="outline">Needs confirmation</Badge>
                          )}
                        </div>
                        <p className="mt-3 text-sm text-muted-foreground">
                          Last confirmed: {formatDate(record.confirmedAt)}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Member ID, payer, group, and plan names are stored
                          encrypted and are reviewed from the insurance intake
                          workflow.
                        </p>
                      </div>
                      <div className="grid gap-2 text-sm text-muted-foreground sm:min-w-44">
                        <div className="flex items-center gap-2">
                          <FileImage className="size-4" aria-hidden="true" />
                          Front card: {record.frontStorageId ? "Uploaded" : "Missing"}
                        </div>
                        <div className="flex items-center gap-2">
                          <FileImage className="size-4" aria-hidden="true" />
                          Back card: {record.backStorageId ? "Uploaded" : "Missing"}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-border bg-background p-4">
                <p className="font-medium">No insurance on file yet.</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Add insurance, self-pay, or sliding-scale details before
                  booking so the clinic can check eligibility and billing
                  readiness.
                </p>
                <Button asChild className="mt-4">
                  <Link href="/patient/insurance">Add insurance</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Button asChild variant="outline">
          <Link href="/account">Back</Link>
        </Button>
      </section>
    </main>
  );
}
