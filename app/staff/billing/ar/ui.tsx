"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import {
  BarChart3,
  CreditCard,
  Download,
  Eye,
  Layers,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  User,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type BucketKey = "0_30" | "31_60" | "61_90" | "90_plus";
type ArSummary = {
  asOf: number;
  benchmarkDaysHealthy: number;
  avgDaysInAr: number;
  totalOutstandingCents: number;
  timelyFilingRiskDays: number;
  byPayer: Record<
    string,
    {
      payerCategory: string;
      buckets: Record<BucketKey, { count: number; dollarsCents: number }>;
      timelyRiskCount: number;
    }
  >;
  byPayerCategory: Record<string, { dollarsCents: number; count: number }>;
  byTherapist: Record<string, { dollarsCents: number; count: number }>;
};
type ArClaimRow = {
  claimId: string;
  status: string;
  externalClaimId: string | null;
  payerName: string;
  payerCategory: string;
  payerSequence: string;
  patientId: string | null;
  patientDisplayName: string;
  patientDateOfBirth: string | null;
  patientEmail: string | null;
  patientPhone: string | null;
  patientAddress?: string | null;
  patientStatus?: string | null;
  patientIsMinor?: boolean | null;
  patientFinancialDecisionAuthority?: string | null;
  therapistDisplayName: string;
  earliestDosUtcMs: number;
  daysInAr: number;
  expectedCents: number;
  paidCents: number;
  outstandingCents: number;
  chargeCount: number;
  insurance: {
    coverageOrder: string;
    coverageStatus: string;
    eligibilityMockScenario: string | null;
    confirmedAt: number | null;
    hasMemberId: boolean;
    hasGroupNumber: boolean;
    hasPlanName: boolean;
    hasPayer: boolean;
    memberId?: string | null;
    groupNumber?: string | null;
    planName?: string | null;
    payer?: string | null;
    ocrTextPreview: string | null;
  } | null;
  eligibility: {
    status: string;
    reasonCode: string | null;
    reasonText: string | null;
    checkedAt: number;
    copayCents: number | null;
    coverageEndDateIso: string | null;
    medicaidRedeterminationDateIso: string | null;
  } | null;
};

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function bucketLabel(bucket: string) {
  if (bucket === "0_30") return "0-30";
  if (bucket === "31_60") return "31-60";
  if (bucket === "61_90") return "61-90";
  return "90+";
}

function plain(value?: string | null) {
  return value?.replaceAll("_", " ") ?? "-";
}

function shortDate(value?: number | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "-";
}

function PatientInsuranceBlock({ row }: { row: ArClaimRow }) {
  return (
    <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
      <div className="rounded-md border border-border/70 p-2">
        <div className="mb-1 flex items-center gap-1 font-semibold">
          <User className="size-3.5 text-primary" aria-hidden="true" />
          Patient
        </div>
        <div className="space-y-1 text-muted-foreground">
          <p>DOB: {row.patientDateOfBirth ?? "-"}</p>
          <p>Email: {row.patientEmail ?? "-"}</p>
          <p>Phone: {row.patientPhone ?? "-"}</p>
          <p className="whitespace-pre-line">
            Address: {row.patientAddress ?? "-"}
          </p>
          <p>Status: {plain(row.patientStatus)}</p>
        </div>
      </div>
      <div className="rounded-md border border-border/70 p-2">
        <div className="mb-1 flex items-center gap-1 font-semibold">
          <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
          Insurance
        </div>
        <div className="space-y-1 text-muted-foreground">
          <p>
            {row.insurance
              ? `${row.insurance.payer ?? "Payer not captured"} / ${
                  row.insurance.planName ?? plain(row.insurance.coverageStatus)
                }`
              : "No insurance record"}
          </p>
          <p>Member ID: {row.insurance?.memberId ?? "-"}</p>
          <p>Group: {row.insurance?.groupNumber ?? "-"}</p>
          <p>
            Eligibility:{" "}
            {row.eligibility
              ? `${plain(row.eligibility.status)} (${shortDate(
                  row.eligibility.checkedAt,
                )})`
              : "not checked"}
          </p>
          <p>
            IDs on file:{" "}
            {row.insurance
              ? [
                  row.insurance.hasMemberId ? "member" : null,
                  row.insurance.hasGroupNumber ? "group" : null,
                  row.insurance.hasPlanName ? "plan" : null,
                  row.insurance.hasPayer ? "payer" : null,
                ]
                  .filter(Boolean)
                  .join(", ") || "none"
              : "-"}
          </p>
        </div>
      </div>
    </div>
  );
}

export function ArAgingClient(props: {
  clerkUserId: string;
  devRole?: "patient" | "therapist" | "supervisor" | "admin";
  initial: ArSummary | null;
  initialOpenClaims: ArClaimRow[];
}) {
  const live = useQuery(api.ar.getSummary, {
    actorClerkUserId: props.clerkUserId,
    devRole: props.devRole,
  }) as ArSummary | null | undefined;
  const summary = (live ??
    (props.initial as ArSummary | null)) as ArSummary | null;

  const [view, setView] = useState<
    "payer" | "client" | "category" | "therapist" | "snapshots"
  >("payer");
  const [search, setSearch] = useState("");

  const [drill, setDrill] = useState<{
    payer: string;
    bucket: BucketKey;
  } | null>(null);
  const drillRows = useQuery(
    api.ar.listClaimsForCell,
    drill
      ? {
          actorClerkUserId: props.clerkUserId,
          devRole: props.devRole,
          payerName: drill.payer,
          bucket: drill.bucket,
          limit: 50,
        }
      : "skip",
  );
  const liveOpenClaims = useQuery(api.ar.listOpenClaimDetails, {
    actorClerkUserId: props.clerkUserId,
    devRole: props.devRole,
    limit: 50,
  }) as ArClaimRow[] | undefined;
  const initialByClaimId = useMemo(
    () => new Map(props.initialOpenClaims.map((row) => [row.claimId, row])),
    [props.initialOpenClaims],
  );
  const openClaims = useMemo(() => {
    const rows = liveOpenClaims ?? props.initialOpenClaims;
    return rows.map((row) => {
      const initial = initialByClaimId.get(row.claimId);
      return {
        ...initial,
        ...row,
        insurance: row.insurance
          ? {
              ...(initial?.insurance ?? {}),
              ...row.insurance,
            }
          : (initial?.insurance ?? null),
      };
    }) as ArClaimRow[];
  }, [initialByClaimId, liveOpenClaims, props.initialOpenClaims]);
  const arTotal = summary?.totalOutstandingCents ?? 0;
  const timelyRiskTotal = useMemo(() => {
    const byPayer = summary?.byPayer ?? {};
    return Object.values(byPayer).reduce(
      (sum, row) => sum + row.timelyRiskCount,
      0,
    );
  }, [summary?.byPayer]);

  const therapistTotals = useQuery(api.ar.listTherapistTotals, {
    actorClerkUserId: props.clerkUserId,
    devRole: props.devRole,
    limit: 50,
  }) as
    | Array<{
        therapistId: string;
        therapistName: string;
        dollarsCents: number;
        count: number;
      }>
    | undefined;

  const snapshots = useQuery(api.ar.listSnapshots, {
    actorClerkUserId: props.clerkUserId,
    devRole: props.devRole,
    limit: 20,
  }) as
    | Array<{
        _id: string;
        capturedAt: number;
        snapshotJson: string;
      }>
    | undefined;

  const payers = useMemo(() => {
    const byPayer = summary?.byPayer ?? {};
    return Object.keys(byPayer).sort((a, b) => a.localeCompare(b));
  }, [summary?.byPayer]);

  const payerCategories = useMemo(() => {
    const by = summary?.byPayerCategory ?? {};
    return Object.keys(by).sort((a, b) => a.localeCompare(b));
  }, [summary?.byPayerCategory]);
  const filteredOpenClaims = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return openClaims;
    return openClaims.filter((row) =>
      [
        row.patientDisplayName,
        row.patientDateOfBirth,
        row.patientEmail,
        row.patientPhone,
        row.patientAddress,
        row.payerName,
        row.externalClaimId,
        row.insurance?.payer,
        row.insurance?.planName,
        row.insurance?.memberId,
        row.insurance?.groupNumber,
        row.therapistDisplayName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [openClaims, search]);
  const clientRows = useMemo(() => {
    const byClient = new Map<
      string,
      {
        patientId: string | null;
        patientDisplayName: string;
        patientDateOfBirth: string | null;
        patientEmail: string | null;
        patientPhone: string | null;
        patientAddress?: string | null;
        patientStatus?: string | null;
        patientIsMinor?: boolean | null;
        patientFinancialDecisionAuthority?: string | null;
        insurance: ArClaimRow["insurance"];
        eligibility: ArClaimRow["eligibility"];
        oldestDosUtcMs: number;
        maxDaysInAr: number;
        claimCount: number;
        outstandingCents: number;
        expectedCents: number;
        paidCents: number;
        payerNames: Set<string>;
        latestClaimId: string;
      }
    >();

    for (const row of filteredOpenClaims) {
      const key = row.patientId ?? row.patientDisplayName;
      const existing = byClient.get(key);
      if (!existing) {
        byClient.set(key, {
          patientId: row.patientId,
          patientDisplayName: row.patientDisplayName,
          patientDateOfBirth: row.patientDateOfBirth,
          patientEmail: row.patientEmail,
          patientPhone: row.patientPhone,
          patientAddress: row.patientAddress,
          patientStatus: row.patientStatus,
          patientIsMinor: row.patientIsMinor,
          patientFinancialDecisionAuthority:
            row.patientFinancialDecisionAuthority,
          insurance: row.insurance,
          eligibility: row.eligibility,
          oldestDosUtcMs: row.earliestDosUtcMs,
          maxDaysInAr: row.daysInAr,
          claimCount: 1,
          outstandingCents: row.outstandingCents,
          expectedCents: row.expectedCents,
          paidCents: row.paidCents,
          payerNames: new Set([row.payerName]),
          latestClaimId: row.claimId,
        });
        continue;
      }

      existing.oldestDosUtcMs = Math.min(
        existing.oldestDosUtcMs,
        row.earliestDosUtcMs,
      );
      existing.maxDaysInAr = Math.max(existing.maxDaysInAr, row.daysInAr);
      existing.claimCount += 1;
      existing.outstandingCents += row.outstandingCents;
      existing.expectedCents += row.expectedCents;
      existing.paidCents += row.paidCents;
      existing.payerNames.add(row.payerName);
      if (!existing.insurance && row.insurance) existing.insurance = row.insurance;
      if (!existing.eligibility && row.eligibility)
        existing.eligibility = row.eligibility;
    }

    return Array.from(byClient.values()).sort(
      (a, b) => b.outstandingCents - a.outstandingCents,
    );
  }, [filteredOpenClaims]);

  function exportCsv() {
    const byPayer = summary?.byPayer ?? {};
    const header = ["payer", "payerCategory", "bucket", "count", "dollars"];
    const rows: string[] = [header.join(",")];
    for (const payer of Object.keys(byPayer)) {
      const item = byPayer[payer];
      for (const bucket of ["0_30", "31_60", "61_90", "90_plus"] as const) {
        const cell = item.buckets[bucket];
        rows.push(
          [
            payer,
            item.payerCategory ?? "unknown",
            bucket,
            String(cell.count),
            String(cell.dollarsCents),
          ].join(","),
        );
      }
    }
    const blob = new Blob([rows.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ar-aging-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="p-4 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">A/R view</p>
            <div className="flex overflow-hidden rounded-md border border-border">
              <button
                type="button"
                onClick={() => setView("payer")}
                className={[
                  "px-3 py-1.5 text-xs",
                  view === "payer" ? "bg-muted font-semibold" : "hover:bg-muted/40",
                ].join(" ")}
              >
                Payers
              </button>
              <button
                type="button"
                onClick={() => setView("category")}
                className={[
                  "px-3 py-1.5 text-xs border-l border-border",
                  view === "category"
                    ? "bg-muted font-semibold"
                    : "hover:bg-muted/40",
                ].join(" ")}
              >
                Categories
              </button>
              <button
                type="button"
                onClick={() => setView("client")}
                className={[
                  "px-3 py-1.5 text-xs border-l border-border",
                  view === "client"
                    ? "bg-muted font-semibold"
                    : "hover:bg-muted/40",
                ].join(" ")}
              >
                Clients
              </button>
              <button
                type="button"
                onClick={() => setView("therapist")}
                className={[
                  "px-3 py-1.5 text-xs border-l border-border",
                  view === "therapist"
                    ? "bg-muted font-semibold"
                    : "hover:bg-muted/40",
                ].join(" ")}
              >
                Therapists
              </button>
              <button
                type="button"
                onClick={() => setView("snapshots")}
                className={[
                  "px-3 py-1.5 text-xs border-l border-border",
                  view === "snapshots"
                    ? "bg-muted font-semibold"
                    : "hover:bg-muted/40",
                ].join(" ")}
              >
                Trends
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/staff/billing/drafts">
                <Plus className="mr-2 size-4" aria-hidden="true" />
                Add bill
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/staff/billing/post">
                <CreditCard className="mr-2 size-4" aria-hidden="true" />
                Post payment
              </Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
              <Download className="mr-2 size-4" aria-hidden="true" />
              Export CSV
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">Open A/R</div>
            <div className="mt-1 text-lg font-semibold">{money(arTotal)}</div>
          </div>
          <div className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">Timely risk</div>
            <div className="mt-1 text-lg font-semibold">{timelyRiskTotal}</div>
          </div>
          <div className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">As of</div>
            <div className="mt-1 text-sm font-semibold">
              {summary
                ? new Date(summary.asOf).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })
                : "-"}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-md border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
            <div>
              <p className="text-sm font-semibold">Open claims needing follow-up</p>
              <p className="text-xs text-muted-foreground">
                Patient search, billing demographics, insurance, and claim actions
                in one queue.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative block">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search patient, member ID, payer..."
                  className="h-9 w-[280px] rounded-md border border-border bg-background pl-8 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                />
              </label>
              <Badge variant="outline">
                {filteredOpenClaims.length} of {openClaims.length} rows
              </Badge>
            </div>
          </div>
          <div className="overflow-auto">
            <table className="w-full min-w-[1280px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2">Patient</th>
                  <th className="px-3 py-2">Billing profile</th>
                  <th className="px-3 py-2">Insurance</th>
                  <th className="px-3 py-2">Eligibility</th>
                  <th className="px-3 py-2">Payer</th>
                  <th className="px-3 py-2">DOS / Age</th>
                  <th className="px-3 py-2">Open</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredOpenClaims.map((row) => (
                  <tr key={row.claimId} className="border-t border-border/70">
                    <td className="px-3 py-3 align-top">
                      <p className="font-medium">{row.patientDisplayName}</p>
                      <p className="text-xs text-muted-foreground">
                        DOB {row.patientDateOfBirth ?? "-"} |{" "}
                        {row.patientPhone ?? row.patientEmail ?? "no contact"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.patientStatus ? plain(row.patientStatus) : "status -"}
                        {row.patientIsMinor ? " | minor" : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="space-y-1 text-xs text-muted-foreground">
                        <p>Email: {row.patientEmail ?? "-"}</p>
                        <p>Phone: {row.patientPhone ?? "-"}</p>
                        <p className="whitespace-pre-line">
                          Address: {row.patientAddress ?? "-"}
                        </p>
                        <p>
                          Financial authority:{" "}
                          {plain(row.patientFinancialDecisionAuthority)}
                        </p>
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      {row.insurance ? (
                        <div className="space-y-1">
                          <Badge variant="outline">
                            {plain(row.insurance.coverageOrder)}
                          </Badge>
                          <p className="text-xs text-muted-foreground">
                            {row.insurance.payer ?? "Payer not captured"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Plan: {row.insurance.planName ?? plain(row.insurance.coverageStatus)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Member: {row.insurance.memberId ?? "-"} | Group:{" "}
                            {row.insurance.groupNumber ?? "-"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {row.insurance.confirmedAt
                              ? `Confirmed ${shortDate(row.insurance.confirmedAt)}`
                              : "Unconfirmed"}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          No insurance record
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {row.eligibility ? (
                        <div className="space-y-1">
                          <Badge
                            variant={
                              row.eligibility.status === "eligible"
                                ? "secondary"
                                : "outline"
                            }
                          >
                            {plain(row.eligibility.status)}
                          </Badge>
                          <p className="text-xs text-muted-foreground">
                            {row.eligibility.reasonText ??
                              row.eligibility.reasonCode ??
                              `checked ${shortDate(row.eligibility.checkedAt)}`}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Not checked
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <p className="font-medium">{row.payerName}</p>
                      <p className="text-xs text-muted-foreground">
                        {plain(row.payerCategory)} | {plain(row.payerSequence)}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <p>{shortDate(row.earliestDosUtcMs)}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.daysInAr} days in A/R
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top font-semibold">
                      {money(row.outstandingCents)}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/staff/billing/claims/${row.claimId}`}>
                            <Eye className="mr-2 size-4" aria-hidden="true" />
                            Claim
                          </Link>
                        </Button>
                        {row.patientId ? (
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/staff/billing/patients/${row.patientId}`}>
                              <ReceiptText
                                className="mr-2 size-4"
                                aria-hidden="true"
                              />
                              Ledger
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredOpenClaims.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">
                No open A/R claims match the current search.
              </p>
            ) : null}
          </div>
        </div>

        {view === "payer" ? (
          <div className="mt-3 overflow-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-2">Payer</th>
                  <th className="py-2 pr-2">Category</th>
                  {(["0_30", "31_60", "61_90", "90_plus"] as const).map((b) => (
                    <th key={b} className="py-2 pr-2">
                      {bucketLabel(b)}
                    </th>
                  ))}
                  <th className="py-2 pr-2">Timely risk</th>
                </tr>
              </thead>
              <tbody>
                {payers.map((payer) => {
                  const item = summary?.byPayer?.[payer];
                  if (!item) return null;
                  return (
                    <tr key={payer} className="border-t">
                      <td className="py-2 pr-2 font-medium">{payer}</td>
                      <td className="py-2 pr-2">
                        <Badge variant="outline">
                          {item.payerCategory ?? "unknown"}
                        </Badge>
                      </td>
                      {(["0_30", "31_60", "61_90", "90_plus"] as const).map((b) => {
                        const cell = item.buckets[b];
                        const isRisk = b === "90_plus" && item.timelyRiskCount > 0;
                        return (
                          <td key={b} className="py-2 pr-2">
                            <button
                              type="button"
                              className={[
                                "w-full rounded-md border px-2 py-2 text-left hover:bg-muted/30",
                                isRisk ? "border-amber-300 bg-amber-50/40" : "",
                              ].join(" ")}
                              onClick={() => setDrill({ payer, bucket: b })}
                            >
                              <div className="text-xs text-muted-foreground">
                                {cell.count} claims
                              </div>
                              <div className="font-semibold">{money(cell.dollarsCents)}</div>
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-2 pr-2">
                        <Badge variant={item.timelyRiskCount ? "secondary" : "outline"}>
                          {item.timelyRiskCount}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {view === "category" ? (
          <div className="mt-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {payerCategories.map((cat) => {
                const item = summary?.byPayerCategory?.[cat];
                if (!item) return null;
                return (
                  <div key={cat} className="rounded-md border border-border p-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Layers className="size-4 text-primary" aria-hidden="true" />
                      {cat}
                    </div>
                    <div className="mt-2 text-2xl font-semibold">
                      {money(item.dollarsCents)}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {item.count} open claims
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {view === "client" ? (
          <div className="mt-3 overflow-auto">
            <table className="w-full min-w-[1180px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Client</th>
                  <th className="py-2 pr-3">Billing profile</th>
                  <th className="py-2 pr-3">Insurance</th>
                  <th className="py-2 pr-3">Payers</th>
                  <th className="py-2 pr-3">Oldest DOS / Age</th>
                  <th className="py-2 pr-3">Claims</th>
                  <th className="py-2 pr-3">Open A/R</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {clientRows.map((client) => (
                  <tr
                    key={client.patientId ?? client.patientDisplayName}
                    className="border-t"
                  >
                    <td className="py-3 pr-3 align-top">
                      <p className="font-medium">{client.patientDisplayName}</p>
                      <p className="text-xs text-muted-foreground">
                        DOB {client.patientDateOfBirth ?? "-"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {client.patientStatus ? plain(client.patientStatus) : "status -"}
                        {client.patientIsMinor ? " | minor" : ""}
                      </p>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <div className="space-y-1 text-xs text-muted-foreground">
                        <p>Email: {client.patientEmail ?? "-"}</p>
                        <p>Phone: {client.patientPhone ?? "-"}</p>
                        <p className="whitespace-pre-line">
                          Address: {client.patientAddress ?? "-"}
                        </p>
                        <p>
                          Financial authority:{" "}
                          {plain(client.patientFinancialDecisionAuthority)}
                        </p>
                      </div>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      {client.insurance ? (
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <Badge variant="outline">
                            {plain(client.insurance.coverageOrder)}
                          </Badge>
                          <p>{client.insurance.payer ?? "Payer not captured"}</p>
                          <p>
                            Plan:{" "}
                            {client.insurance.planName ??
                              plain(client.insurance.coverageStatus)}
                          </p>
                          <p>
                            Member: {client.insurance.memberId ?? "-"} | Group:{" "}
                            {client.insurance.groupNumber ?? "-"}
                          </p>
                          <p>
                            Eligibility:{" "}
                            {client.eligibility
                              ? plain(client.eligibility.status)
                              : "not checked"}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          No insurance record
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        {Array.from(client.payerNames).map((payer) => (
                          <Badge key={payer} variant="secondary">
                            {payer}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <p>{shortDate(client.oldestDosUtcMs)}</p>
                      <p className="text-xs text-muted-foreground">
                        {client.maxDaysInAr} days in A/R
                      </p>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <Badge variant="outline">{client.claimCount}</Badge>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <p className="font-semibold">
                        {money(client.outstandingCents)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Expected {money(client.expectedCents)} | Paid{" "}
                        {money(client.paidCents)}
                      </p>
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <div className="flex flex-wrap gap-2">
                        {client.patientId ? (
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/staff/billing/patients/${client.patientId}`}
                            >
                              <ReceiptText
                                className="mr-2 size-4"
                                aria-hidden="true"
                              />
                              Ledger
                            </Link>
                          </Button>
                        ) : null}
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/staff/billing/claims/${client.latestClaimId}`}>
                            <Eye className="mr-2 size-4" aria-hidden="true" />
                            Claim
                          </Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {clientRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No clients match the current A/R search.
              </p>
            ) : null}
          </div>
        ) : null}

        {view === "therapist" ? (
          <div className="mt-3 overflow-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-2">Therapist</th>
                  <th className="py-2 pr-2">Outstanding</th>
                  <th className="py-2 pr-2">Charges</th>
                </tr>
              </thead>
              <tbody>
                {(therapistTotals ?? []).map((t) => (
                  <tr key={t.therapistId} className="border-t">
                    <td className="py-2 pr-2 font-medium">
                      <div className="flex items-center gap-2">
                        <User className="size-4 text-primary" aria-hidden="true" />
                        {t.therapistName}
                      </div>
                    </td>
                    <td className="py-2 pr-2 font-semibold">{money(t.dollarsCents)}</td>
                    <td className="py-2 pr-2 text-muted-foreground">{t.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(therapistTotals ?? []).length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No therapist totals yet.
              </p>
            ) : null}
          </div>
        ) : null}

        {view === "snapshots" ? (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <BarChart3 className="size-4 text-primary" aria-hidden="true" />
              Latest snapshots
            </div>
            {(snapshots ?? []).map((s) => {
              let parsed: Partial<ArSummary> | null = null;
              try {
                parsed = JSON.parse(s.snapshotJson) as Partial<ArSummary>;
              } catch {
                parsed = null;
              }
              return (
                <div key={s._id} className="rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium">
                      {new Date(s.capturedAt).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </div>
                    <Badge variant="outline">Snapshot</Badge>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-muted/30 p-2">
                      <div className="text-xs text-muted-foreground">Total A/R</div>
                      <div className="text-sm font-semibold">
                        {parsed ? money(parsed.totalOutstandingCents ?? 0) : "—"}
                      </div>
                    </div>
                    <div className="rounded-md bg-muted/30 p-2">
                      <div className="text-xs text-muted-foreground">Avg days</div>
                      <div className="text-sm font-semibold">
                        {parsed ? `${parsed.avgDaysInAr ?? 0}` : "—"}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {(snapshots ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No snapshots captured yet.
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Drill-down</p>
          {drill ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDrill(null)}
            >
              Clear
            </Button>
          ) : null}
        </div>
        {!drill ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Select a payer bucket to see underlying claims.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">
              {drill.payer} | {bucketLabel(drill.bucket)}
            </p>
            {!drillRows ? (
              <p className="text-sm text-muted-foreground">Loading...</p>
            ) : drillRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No claims in this cell.
              </p>
            ) : (
              (drillRows as ArClaimRow[]).map((raw) => {
                const initial = initialByClaimId.get(raw.claimId);
                const r = {
                  ...initial,
                  ...raw,
                  insurance: raw.insurance
                    ? {
                        ...(initial?.insurance ?? {}),
                        ...raw.insurance,
                      }
                    : (initial?.insurance ?? null),
                } as ArClaimRow;
                return (
                  <div key={r.claimId} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="secondary">
                        {r.status.replaceAll("_", " ")}
                      </Badge>
                      <Badge variant="outline">{r.daysInAr}d</Badge>
                    </div>
                    <div className="mt-2 space-y-1">
                      <p className="text-sm font-medium">{r.patientDisplayName}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.therapistDisplayName} | {r.payerName} |{" "}
                        {plain(r.payerSequence)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        DOS: {new Date(r.earliestDosUtcMs).toISOString().slice(0, 10)} |
                        Charges: {r.chargeCount} | External:{" "}
                        {r.externalClaimId ?? "-"}
                      </p>
                    </div>
                    <PatientInsuranceBlock row={r} />
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-md bg-muted/30 p-2">
                        <div className="text-muted-foreground">Expected</div>
                        <div className="font-semibold">{money(r.expectedCents)}</div>
                      </div>
                      <div className="rounded-md bg-muted/30 p-2">
                        <div className="text-muted-foreground">Paid</div>
                        <div className="font-semibold">{money(r.paidCents)}</div>
                      </div>
                      <div className="rounded-md bg-muted/30 p-2">
                        <div className="text-muted-foreground">Open</div>
                        <div className="font-semibold">{money(r.outstandingCents)}</div>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/billing/claims/${r.claimId}`}>
                          <Eye className="mr-2 size-4" aria-hidden="true" />
                          Open claim
                        </Link>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link href="/staff/billing/post">Post payment</Link>
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
