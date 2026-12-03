import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { BarChart3, Clock3, DollarSign, ShieldAlert } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function metric(value: number | null | undefined, suffix = "") {
  return typeof value === "number" ? `${value}${suffix}` : "-";
}

type ReportData = {
  windowDays: number;
  summary: {
    claimCount: number;
    chargeCount: number;
    totalPostedCents: number;
    totalOutstandingCents: number;
    denialRatePct: number;
    rejectionRatePct: number;
    firstPassAcceptancePct: number;
    avgDaysDosToSubmit: number | null;
    avgDaysSubmitToPay: number | null;
  };
  payerMix: Array<{ payer: string; claims: number; paidCents: number }>;
  denialByPayer: Array<{ payer: string; count: number }>;
  denialByReason: Array<{ reason: string; count: number }>;
  productivity: Array<{
    therapistId: string;
    therapistName: string;
    count: number;
    expectedCents: number;
  }>;
};

function SimpleTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<Array<string | number>>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
            {headers.map((header) => (
              <th key={header} className="border-b px-3 py-2 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-3 py-5 text-muted-foreground">
                No data in this window.
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="border-b px-3 py-3">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default async function StaffBillingReportsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const reports = (await convex.query(api.billingReports.getBillingReportsForStaff, {
    actorClerkUserId: user.id,
    days: 90,
  })) as ReportData | null;

  if (!reports) redirect("/staff");

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Badge variant="secondary">{reports.windowDays} day window</Badge>
            <h1 className="text-2xl font-semibold tracking-tight">
              Billing reports
            </h1>
            <p className="text-sm text-muted-foreground">
              A/R, denials, payer mix, claim timing, and productivity.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/ar">A/R</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <DollarSign className="size-4 text-primary" aria-hidden="true" />
              Posted payments
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {money(reports.summary.totalPostedCents)}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Denial rate
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {metric(reports.summary.denialRatePct, "%")}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <BarChart3 className="size-4 text-primary" aria-hidden="true" />
              First pass
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {metric(reports.summary.firstPassAcceptancePct, "%")}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Clock3 className="size-4 text-primary" aria-hidden="true" />
              DOS to submit
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {metric(reports.summary.avgDaysDosToSubmit, "d")}
            </p>
          </Card>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="p-4">
            <p className="text-sm font-semibold">Payer mix</p>
            <SimpleTable
              headers={["Payer", "Claims", "Paid"]}
              rows={reports.payerMix.map((row) => [
                row.payer,
                row.claims,
                money(row.paidCents),
              ])}
            />
          </Card>
          <Card className="p-4">
            <p className="text-sm font-semibold">Denials by payer</p>
            <SimpleTable
              headers={["Payer", "Denied claims"]}
              rows={reports.denialByPayer.map((row) => [row.payer, row.count])}
            />
          </Card>
          <Card className="p-4">
            <p className="text-sm font-semibold">Denials by reason</p>
            <SimpleTable
              headers={["Reason", "Count"]}
              rows={reports.denialByReason.map((row) => [row.reason, row.count])}
            />
          </Card>
          <Card className="p-4">
            <p className="text-sm font-semibold">Productivity</p>
            <SimpleTable
              headers={["Therapist", "Charges", "Expected"]}
              rows={reports.productivity.map((row) => [
                row.therapistName,
                row.count,
                money(row.expectedCents),
              ])}
            />
          </Card>
        </div>

        <Card className="p-4">
          <p className="text-sm font-semibold">Timing and volume</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-5">
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Claims</p>
              <p className="text-lg font-semibold">{reports.summary.claimCount}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Charges</p>
              <p className="text-lg font-semibold">{reports.summary.chargeCount}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Outstanding</p>
              <p className="text-lg font-semibold">
                {money(reports.summary.totalOutstandingCents)}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Reject rate</p>
              <p className="text-lg font-semibold">
                {metric(reports.summary.rejectionRatePct, "%")}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Submit to pay</p>
              <p className="text-lg font-semibold">
                {metric(reports.summary.avgDaysSubmitToPay, "d")}
              </p>
            </div>
          </div>
        </Card>
      </section>
    </main>
  );
}
