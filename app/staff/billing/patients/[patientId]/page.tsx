import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FileText, ReceiptText, WalletCards } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PatientBillingSetup } from "./billing-setup";

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function formatWhen(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

type Ledger = {
  patient: {
    _id: Id<"patients">;
    displayName: string;
  };
  summary: {
    totalChargeBalanceCents: number;
    patientPaymentsTotalCents: number;
    openStatementTotalCents: number;
    aging: {
      currentCents: number;
      d31to60Cents: number;
      d61to90Cents: number;
      over90Cents: number;
    };
  };
  charges: Array<{
    _id: Id<"charges">;
    dateOfServiceUtcMs: number;
    cpt: string;
    status: string;
    expectedReimbursementCents?: number | null;
    patientOwesCents?: number | null;
    patientPaidCents?: number | null;
    patientWriteOffCents?: number | null;
  }>;
  statements: Array<{
    _id: Id<"patientStatements">;
    status: string;
    totalDueCents: number;
    dueDateIso?: string | null;
    createdAt: number;
  }>;
  payments: Array<{
    _id: Id<"patientPayments">;
    kind: string;
    status: string;
    amountCents: number;
    createdAt: number;
    succeededAt?: number | null;
  }>;
  paymentPlans: Array<{
    _id: Id<"paymentPlans">;
    status: string;
    totalCents: number;
    installmentCents: number;
    intervalDays: number;
    nextChargeAt?: number | null;
  }>;
  timeline: Array<{
    id: string;
    kind: string;
    at: number;
    label: string;
    amountCents: number;
    status: string;
  }>;
};

export default async function StaffPatientLedgerPage(props: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<{ appointmentId?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const { patientId } = await props.params;
  const { appointmentId } = await props.searchParams;
  const convex = getConvexServerClient();
  const ledger = (await convex.query(api.claims.getPatientLedgerForStaff, {
    actorClerkUserId: user.id,
    devRole,
    patientId: patientId as Id<"patients">,
  })) as Ledger | null;

  if (!ledger) notFound();

  const aging = ledger.summary.aging;
  const expectedTotalCents = ledger.charges.reduce(
    (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
    0,
  );
  const patientResponsibilityTotalCents = ledger.charges.reduce(
    (sum, charge) => sum + (charge.patientOwesCents ?? 0),
    0,
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/staff/billing/claims">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Claims
              </Link>
            </Button>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {ledger.patient.displayName}
              </h1>
              <p className="text-sm text-muted-foreground">Patient ledger</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`/staff/patients/${ledger.patient._id}`}>Chart</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/post">Post payment</Link>
            </Button>
          </div>
        </div>

        <PatientBillingSetup
          actorClerkUserId={user.id}
          devRole={devRole}
          patientId={patientId as Id<"patients">}
          appointmentId={appointmentId as Id<"appointments"> | undefined}
        />

        <div className="grid gap-3 md:grid-cols-5">
          <Card className="p-4">
            <p className="text-sm font-medium">Patient balance</p>
            <p className="mt-2 text-2xl font-semibold">
              {money(ledger.summary.totalChargeBalanceCents)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium">Expected reimbursement</p>
            <p className="mt-2 text-2xl font-semibold">
              {money(expectedTotalCents)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium">Patient responsibility</p>
            <p className="mt-2 text-2xl font-semibold">
              {money(patientResponsibilityTotalCents)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium">Open statements</p>
            <p className="mt-2 text-2xl font-semibold">
              {money(ledger.summary.openStatementTotalCents)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium">Charges</p>
            <p className="mt-2 text-2xl font-semibold">
              {ledger.charges.length}
            </p>
          </Card>
        </div>

        <Card className="p-4">
          <p className="text-sm font-semibold">Aging</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">0-30</p>
              <p className="text-lg font-semibold">
                {money(aging.currentCents)}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">31-60</p>
              <p className="text-lg font-semibold">
                {money(aging.d31to60Cents)}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">61-90</p>
              <p className="text-lg font-semibold">
                {money(aging.d61to90Cents)}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">90+</p>
              <p className="text-lg font-semibold">
                {money(aging.over90Cents)}
              </p>
            </div>
          </div>
        </Card>

        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ReceiptText className="size-4 text-primary" aria-hidden="true" />
              Charges
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                    <th className="border-b px-3 py-2 font-medium">DOS</th>
                    <th className="border-b px-3 py-2 font-medium">CPT</th>
                    <th className="border-b px-3 py-2 font-medium">Status</th>
                    <th className="border-b px-3 py-2 font-medium">Expected</th>
                    <th className="border-b px-3 py-2 font-medium">Owes</th>
                    <th className="border-b px-3 py-2 font-medium">Paid</th>
                    <th className="border-b px-3 py-2 font-medium">
                      Write-off
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.charges.map((charge) => (
                    <tr key={String(charge._id)}>
                      <td className="border-b px-3 py-3">
                        {formatWhen(charge.dateOfServiceUtcMs)}
                      </td>
                      <td className="border-b px-3 py-3 font-medium">
                        {charge.cpt}
                      </td>
                      <td className="border-b px-3 py-3">
                        <Badge variant="secondary">{charge.status}</Badge>
                      </td>
                      <td className="border-b px-3 py-3">
                        {money(charge.expectedReimbursementCents)}
                      </td>
                      <td className="border-b px-3 py-3">
                        {money(charge.patientOwesCents)}
                      </td>
                      <td className="border-b px-3 py-3">
                        {money(charge.patientPaidCents)}
                      </td>
                      <td className="border-b px-3 py-3">
                        {money(charge.patientWriteOffCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="space-y-5">
            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                Statements
              </div>
              <div className="mt-4 space-y-3">
                {ledger.statements.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No statements.
                  </p>
                ) : (
                  ledger.statements.map((statement) => (
                    <div
                      key={String(statement._id)}
                      className="rounded-md border p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="secondary">{statement.status}</Badge>
                        <span className="text-sm font-medium">
                          {money(statement.totalDueCents)}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Created {formatWhen(statement.createdAt)} | Due{" "}
                        {statement.dueDateIso ?? "-"}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <WalletCards
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Payment plans
              </div>
              <div className="mt-4 space-y-3">
                {ledger.paymentPlans.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No payment plans.
                  </p>
                ) : (
                  ledger.paymentPlans.map((plan) => (
                    <div
                      key={String(plan._id)}
                      className="rounded-md border p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="secondary">{plan.status}</Badge>
                        <span className="text-sm font-medium">
                          {money(plan.installmentCents)} every{" "}
                          {plan.intervalDays}d
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Total {money(plan.totalCents)} | Next{" "}
                        {formatWhen(plan.nextChargeAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>

        <Card className="p-4">
          <p className="text-sm font-semibold">Timeline</p>
          <div className="mt-4 space-y-3">
            {ledger.timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No ledger activity.
              </p>
            ) : (
              ledger.timeline.map((item) => (
                <div
                  key={`${item.kind}-${item.id}`}
                  className="rounded-md border p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {item.kind.replaceAll("_", " ")}
                      </Badge>
                      <span className="text-sm font-medium">{item.label}</span>
                    </div>
                    <span className="text-sm font-semibold">
                      {money(item.amountCents)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {formatWhen(item.at)} | {item.status}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>
      </section>
    </main>
  );
}
