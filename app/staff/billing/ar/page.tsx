import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { BarChart3, Download, ShieldAlert, TrendingUp } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { decryptField } from "@/lib/field-encryption";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ArAgingClient } from "./ui";

function safeDecryptField(value?: string | null) {
  try {
    return decryptField(value ?? undefined);
  } catch {
    return undefined;
  }
}

function formatAddress(parts: {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}) {
  const line1 = [parts.addressLine1, parts.addressLine2]
    .filter(Boolean)
    .join(" ");
  const cityStateZip = [
    [parts.city, parts.state].filter(Boolean).join(", "),
    parts.postalCode,
  ]
    .filter(Boolean)
    .join(" ");

  return [line1, cityStateZip].filter(Boolean).join("\n") || null;
}

export default async function BillingArPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const summary = await convex.query(api.ar.getSummary, {
    actorClerkUserId: user.id,
    devRole,
  });
  const initialOpenClaims = await convex.query(api.ar.listOpenClaimDetails, {
    actorClerkUserId: user.id,
    devRole,
    limit: 100,
  });
  const enrichedOpenClaims = initialOpenClaims.map((row) => ({
    ...row,
    patientDateOfBirth:
      safeDecryptField(row.encryptedPatientDateOfBirth) ??
      row.patientDateOfBirth,
    patientEmail: safeDecryptField(row.encryptedPatientEmail) ?? row.patientEmail,
    patientPhone: safeDecryptField(row.encryptedPatientPhone) ?? row.patientPhone,
    patientAddress: formatAddress({
      addressLine1: safeDecryptField(row.encryptedPatientAddressLine1),
      addressLine2: safeDecryptField(row.encryptedPatientAddressLine2),
      city: safeDecryptField(row.encryptedPatientCity),
      state: safeDecryptField(row.encryptedPatientStateOfResidence),
      postalCode: safeDecryptField(row.encryptedPatientPostalCode),
    }),
    insurance: row.insurance
      ? {
          ...row.insurance,
          memberId: safeDecryptField(row.insurance.encryptedMemberId) ?? null,
          groupNumber:
            safeDecryptField(row.insurance.encryptedGroupNumber) ?? null,
          planName: safeDecryptField(row.insurance.encryptedPlanName) ?? null,
          payer: safeDecryptField(row.insurance.encryptedPayer) ?? null,
        }
      : null,
  }));

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">A/R aging</h1>
            <p className="text-sm text-muted-foreground">
              Behavioral health benchmark: under{" "}
              {summary?.benchmarkDaysHealthy ?? 45} days is generally healthy.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/scrub">Billing Bot</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/denials">Denials</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/era">ERA</Link>
            </Button>
            <Button asChild>
              <Link href="/staff/billing/replay-lab">Claim Replay Lab</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="size-4" aria-hidden="true" />
              Days in A/R
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {summary ? summary.avgDaysInAr : "—"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Average across open claims with outstanding dollars.
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <BarChart3 className="size-4" aria-hidden="true" />
              Total A/R
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {summary
                ? `$${(summary.totalOutstandingCents / 100).toFixed(2)}`
                : "—"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Outstanding expected reimbursement (placeholder).
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert
                className="size-4 text-amber-600"
                aria-hidden="true"
              />
              Timely filing risk
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Highlighting claims older than{" "}
              {summary?.timelyFilingRiskDays ?? 150} days.
            </p>
            <Badge
              variant="outline"
              className="mt-2 inline-flex items-center gap-1"
            >
              <Download className="size-3" aria-hidden="true" />
              Export available
            </Badge>
          </Card>
        </div>

        <ArAgingClient
          clerkUserId={user.id}
          devRole={devRole}
          initial={summary}
          initialOpenClaims={enrichedOpenClaims}
        />
      </section>
    </main>
  );
}
