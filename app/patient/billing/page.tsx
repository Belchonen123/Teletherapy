import Link from "next/link";
import {
  CreditCard,
  DollarSign,
  FileImage,
  FileText,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatementPayButton } from "./ui";

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function formatCoverageStatus(status: string) {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(timestamp?: number | null) {
  if (!timestamp) return "Not confirmed";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(timestamp);
}

function formatIsoDate(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00Z`));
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
  const [portalBilling, insuranceRecords] = await Promise.all([
    convex.query(api.patientBilling.getPortalBillingForActor, {
      actorClerkUserId: userId,
    }),
    role === "patient"
      ? convex.query(api.insurance.listMine, {
          actorClerkUserId: userId,
        })
      : Promise.resolve([]),
  ]);

  const summary = portalBilling?.summary ?? {
    owedCents: 0,
    paidCents: 0,
    writtenOffCents: 0,
    balanceCents: 0,
    aging: {
      currentCents: 0,
      d31to60Cents: 0,
      d61to90Cents: 0,
      over90Cents: 0,
    },
  };
  const openStatements =
    portalBilling?.statements.filter((statement) => statement.status === "open") ??
    [];
  const sortedInsurance = [...insuranceRecords].sort((a, b) => {
    if (a.coverageOrder === b.coverageOrder) return b.updatedAt - a.updatedAt;
    return a.coverageOrder === "primary" ? -1 : 1;
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-5">
        <div>
          <Badge variant="secondary" className="mb-3">
            Billing
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Payments and statements
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            View patient responsibility, outstanding statements, payments, and
            insurance information.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <DollarSign className="size-4" aria-hidden="true" />
                Balance
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold">
                {money(summary.balanceCents)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Paid</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold">{money(summary.paidCents)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Write-offs</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold">
                {money(summary.writtenOffCents)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Open statements</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold">{openStatements.length}</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="size-5" aria-hidden="true" />
              Outstanding statements
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {openStatements.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No open statements are due.
              </p>
            ) : (
              openStatements.map((statement) => (
                <div key={String(statement._id)} className="rounded-md border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{statement.status}</Badge>
                        <span className="text-sm font-medium">
                          {money(statement.totalDueCents)}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Due {formatIsoDate(statement.dueDateIso)} |{" "}
                        {statement.items.length} items
                      </p>
                    </div>
                    <StatementPayButton
                      statementId={String(statement._id)}
                      disabled={statement.totalDueCents <= 0}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="size-5" aria-hidden="true" />
                Recent payments
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {portalBilling?.payments.length ? (
                portalBilling.payments.slice(0, 8).map((payment) => (
                  <div key={String(payment._id)} className="rounded-md border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary">{payment.status}</Badge>
                      <span className="text-sm font-medium">
                        {money(payment.amountCents)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {payment.kind.replaceAll("_", " ")} |{" "}
                      {formatDate(payment.succeededAt ?? payment.createdAt)}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <WalletCards className="size-5" aria-hidden="true" />
                Payment plans
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {portalBilling?.paymentPlans.length ? (
                portalBilling.paymentPlans.map((plan) => (
                  <div key={String(plan._id)} className="rounded-md border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary">{plan.status}</Badge>
                      <span className="text-sm font-medium">
                        {money(plan.installmentCents)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Every {plan.intervalDays} days | Next{" "}
                      {formatDate(plan.nextChargeAt)}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No payment plan is active.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="size-5" aria-hidden="true" />
                  Insurance
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Coverage details used for eligibility checks,
                  authorizations, and claims.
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
                  <div key={record._id} className="rounded-md border p-4">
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
              <div className="rounded-md border border-dashed p-4">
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
