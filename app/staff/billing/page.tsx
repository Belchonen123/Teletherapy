import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FlaskConical,
  Landmark,
  ReceiptText,
  ShieldAlert,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type ReportData = {
  summary: {
    totalPostedCents: number;
    totalOutstandingCents: number;
    denialRatePct: number;
    firstPassAcceptancePct: number;
    avgDaysDosToSubmit: number | null;
  };
};

type ArSummary = {
  avgDaysInAr: number | null;
  totalOutstandingCents: number;
};

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function metric(value?: number | null, suffix = "") {
  return typeof value === "number" ? `${value}${suffix}` : "-";
}

function QueueCard({
  title,
  description,
  href,
  count,
  badge,
  tone = "default",
}: {
  title: string;
  description: string;
  href: string;
  count?: number | string;
  badge?: string;
  tone?: "default" | "warning" | "success";
}) {
  const toneClass =
    tone === "warning"
      ? "border-amber-200 bg-amber-50/60"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50/60"
        : "";

  return (
    <Card className={`p-4 ${toneClass}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {count !== undefined ? (
          <Badge variant={tone === "warning" ? "secondary" : "outline"}>
            {count}
          </Badge>
        ) : null}
      </div>
      <div className="mt-4 flex items-center justify-between gap-2">
        {badge ? <Badge variant="secondary">{badge}</Badge> : <span />}
        <Button asChild size="sm" variant="outline">
          <Link href={href}>Open</Link>
        </Button>
      </div>
    </Card>
  );
}

export default async function BillingHome() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [
    reports,
    arSummary,
    drafts,
    held,
    submittedClaims,
    deniedClaims,
    draftAppeals,
    awaitingAppeals,
    unmatchedEra,
    recentStatements,
    openBatches,
    paymentPlans,
  ] = await Promise.all([
    convex.query(api.billingReports.getBillingReportsForStaff, {
      actorClerkUserId: user.id,
      days: 90,
    }) as Promise<ReportData | null>,
    convex.query(api.ar.getSummary, {
      actorClerkUserId: user.id,
    }) as Promise<ArSummary | null>,
    convex.query(api.claims.listDraftChargesForStaff, {
      actorClerkUserId: user.id,
      limit: 200,
    }),
    convex.query(api.claims.listHeldChargesForStaff, {
      actorClerkUserId: user.id,
      limit: 200,
    }),
    convex.query(api.claims.listClaimsForStaff, {
      actorClerkUserId: user.id,
      status: "submitted",
    }),
    convex.query(api.denials.listDeniedClaims, {
      actorClerkUserId: user.id,
      limit: 100,
    }),
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "draft",
      limit: 100,
    }),
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "awaiting_response",
      limit: 100,
    }),
    convex.query(api.era.listUnmatched, {
      actorClerkUserId: user.id,
      limit: 100,
    }),
    convex.query(api.claims.listRecentPatientStatementsForStaff, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
    convex.query(api.claims.listPostingBatchesForStaff, {
      actorClerkUserId: user.id,
      status: "open",
      limit: 50,
    }),
    convex.query(api.patientBilling.listPaymentPlansForStaff, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
  ]);

  const summary = reports?.summary;
  const workQueueCount =
    drafts.length +
    held.length +
    deniedClaims.length +
    draftAppeals.length +
    awaitingAppeals.length +
    unmatchedEra.length;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Badge variant="secondary">Revenue cycle</Badge>
            <h1 className="text-2xl font-semibold tracking-tight">
              Billing command center
            </h1>
            <p className="text-sm text-muted-foreground">
              Start here for charge review, claims, denials, appeals, payment
              posting, patient billing, and reporting.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/reports">Reports</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-5">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ClipboardList className="size-4 text-primary" aria-hidden="true" />
              Work queue
            </div>
            <p className="mt-2 text-2xl font-semibold">{workQueueCount}</p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Landmark className="size-4 text-primary" aria-hidden="true" />
              A/R
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {money(arSummary?.totalOutstandingCents ?? summary?.totalOutstandingCents)}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <CreditCard className="size-4 text-primary" aria-hidden="true" />
              Posted
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {money(summary?.totalPostedCents)}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Denials
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {metric(summary?.denialRatePct, "%")}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <BarChart3 className="size-4 text-primary" aria-hidden="true" />
              First pass
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {metric(summary?.firstPassAcceptancePct, "%")}
            </p>
          </Card>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Needs attention</h2>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <QueueCard
                title="Draft charges"
                description="Approve, edit, hold, or release charge drafts."
                href="/staff/billing/drafts"
                count={drafts.length}
                badge={`${held.length} held`}
                tone={drafts.length || held.length ? "warning" : "success"}
              />
              <QueueCard
                title="Claims"
                description="Review submitted claims and payer responses."
                href="/staff/billing/claims"
                count={submittedClaims.length}
                badge="837P / 277CA"
              />
              <QueueCard
                title="Denials"
                description="Open denied claims and start appeal drafts."
                href="/staff/billing/denials"
                count={deniedClaims.length}
                badge="Appeal-ready"
                tone={deniedClaims.length ? "warning" : "success"}
              />
              <QueueCard
                title="Appeals"
                description="Track drafts, filed appeals, and outcomes."
                href="/staff/billing/appeals"
                count={draftAppeals.length + awaitingAppeals.length}
                badge={`${awaitingAppeals.length} awaiting`}
                tone={draftAppeals.length ? "warning" : "default"}
              />
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <ReceiptText className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Cash and patient billing</h2>
            </div>
            <div className="grid gap-3">
              <QueueCard
                title="ERA posting"
                description="Upload 835s and match unmatched payments."
                href="/staff/billing/era"
                count={unmatchedEra.length}
                badge="835"
                tone={unmatchedEra.length ? "warning" : "success"}
              />
              <QueueCard
                title="Manual posting"
                description="Post payments, adjustments, denials, and write-offs."
                href="/staff/billing/post"
                badge="Payments"
              />
              <QueueCard
                title="Posting batches"
                description="Balance batches to money received."
                href="/staff/billing/batches"
                count={openBatches.length}
                badge="Open"
              />
              <QueueCard
                title="Statements and plans"
                description="Generate statements and manage payment plans."
                href="/staff/billing/statements"
                count={recentStatements.length}
                badge={`${paymentPlans.length} plans`}
              />
            </div>
          </section>
        </div>

        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="size-4 text-emerald-600"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold">Operational modules</p>
              </div>
              <p className="text-xs text-muted-foreground">
                Eligibility, authorizations, A/R, reports, and patient ledgers
                remain available from the billing workspace.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/ar">A/R</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/eligibility">Eligibility</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/authorizations">Authorizations</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/payment-plans">Payment plans</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/reports">Reports</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/staff/billing/replay-lab">
                  <FlaskConical className="mr-2 size-4" aria-hidden="true" />
                  Replay lab
                </Link>
              </Button>
            </div>
          </div>
        </Card>
      </section>
    </main>
  );
}
