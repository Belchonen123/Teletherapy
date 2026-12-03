import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, FileText } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type AppealRow = {
  _id: Id<"appeals">;
  claimId: Id<"claims">;
  status: string;
  payerName?: string | null;
  category?: string | null;
  denialReasonText?: string | null;
  timelyFilingDeadlineIso?: string | null;
  filedAt?: number | null;
  decidedAt?: number | null;
  updatedAt: number;
  draftGeneratedAt?: number | null;
  claimStatus?: string | null;
  externalClaimId?: string | null;
  patientDisplayName: string;
  chargeCount: number;
  earliestDosUtcMs?: number | null;
};

function formatDate(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

function daysToDeadline(deadline?: string | null) {
  if (!deadline) return null;
  const ms = Date.parse(`${deadline}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return Math.ceil((ms - Date.now()) / (24 * 60 * 60 * 1000));
}

function statusVariant(status: string) {
  if (status === "lost" || status === "cancelled") return "destructive" as const;
  if (status === "won" || status === "partial") return "outline" as const;
  return "secondary" as const;
}

export default async function StaffAppealsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [drafts, filed, awaiting, resolved] = await Promise.all([
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "draft",
      limit: 100,
    }),
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "filed",
      limit: 100,
    }),
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "awaiting_response",
      limit: 100,
    }),
    convex.query(api.appeals.listForStaff, {
      actorClerkUserId: user.id,
      status: "won",
      limit: 50,
    }),
  ]);
  const rows = [...drafts, ...filed, ...awaiting, ...resolved] as AppealRow[];
  const urgentCount = rows.filter((row) => {
    const remaining = daysToDeadline(row.timelyFilingDeadlineIso);
    return remaining !== null && remaining <= 14 && row.status === "draft";
  }).length;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Appeals worklist
            </h1>
            <p className="text-sm text-muted-foreground">
              Track draft, filed, awaiting-response, and recovered appeals.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/denials">Denials</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <Card className="p-4">
            <p className="text-sm font-medium text-muted-foreground">Draft</p>
            <p className="mt-2 text-2xl font-semibold">{drafts.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium text-muted-foreground">Filed</p>
            <p className="mt-2 text-2xl font-semibold">{filed.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium text-muted-foreground">
              Awaiting
            </p>
            <p className="mt-2 text-2xl font-semibold">{awaiting.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-medium text-muted-foreground">
              Urgent drafts
            </p>
            <p className="mt-2 text-2xl font-semibold">{urgentCount}</p>
          </Card>
        </div>

        <Card className="p-4">
          {rows.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              No appeals are open yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                    <th className="border-b px-3 py-2 font-medium">Status</th>
                    <th className="border-b px-3 py-2 font-medium">Patient</th>
                    <th className="border-b px-3 py-2 font-medium">Payer</th>
                    <th className="border-b px-3 py-2 font-medium">Denial</th>
                    <th className="border-b px-3 py-2 font-medium">Deadline</th>
                    <th className="border-b px-3 py-2 font-medium">Claim</th>
                    <th className="border-b px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const remaining = daysToDeadline(row.timelyFilingDeadlineIso);
                    const urgent =
                      remaining !== null && remaining <= 14 && row.status === "draft";
                    return (
                      <tr key={String(row._id)} className="align-top">
                        <td className="border-b px-3 py-3">
                          <Badge variant={statusVariant(row.status)}>
                            {row.status.replaceAll("_", " ")}
                          </Badge>
                          {row.draftGeneratedAt ? (
                            <div className="mt-1 text-xs text-muted-foreground">
                              Drafted {formatDate(row.draftGeneratedAt)}
                            </div>
                          ) : null}
                        </td>
                        <td className="border-b px-3 py-3 font-medium">
                          {row.patientDisplayName}
                        </td>
                        <td className="border-b px-3 py-3">
                          {row.payerName ?? "Unknown payer"}
                        </td>
                        <td className="border-b px-3 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">
                              {row.category ?? "other"}
                            </Badge>
                            {urgent ? (
                              <Badge variant="destructive">
                                <AlertTriangle
                                  className="mr-1 inline-block size-3"
                                  aria-hidden="true"
                                />
                                Urgent
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                            {row.denialReasonText ?? "No denial text stored."}
                          </p>
                        </td>
                        <td className="border-b px-3 py-3">
                          <div className="flex items-center gap-1">
                            <Clock className="size-3.5" aria-hidden="true" />
                            {row.timelyFilingDeadlineIso ?? "-"}
                          </div>
                          {remaining !== null ? (
                            <div className="mt-1 text-xs text-muted-foreground">
                              {remaining}d remaining
                            </div>
                          ) : null}
                        </td>
                        <td className="border-b px-3 py-3">
                          <div>{row.externalClaimId ?? String(row.claimId)}</div>
                          <div className="text-xs text-muted-foreground">
                            {row.chargeCount} charge
                            {row.chargeCount === 1 ? "" : "s"} | DOS{" "}
                            {formatDate(row.earliestDosUtcMs)}
                          </div>
                        </td>
                        <td className="border-b px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            <Button asChild size="sm">
                              <Link href={`/staff/billing/denials/${row.claimId}`}>
                                <FileText className="mr-2 size-4" aria-hidden="true" />
                                Open appeal
                              </Link>
                            </Button>
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/staff/billing/claims/${row.claimId}`}>
                                Claim
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
