"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { BarChart3, Download, Eye, Layers, User } from "lucide-react";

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

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function bucketLabel(bucket: string) {
  if (bucket === "0_30") return "0-30";
  if (bucket === "31_60") return "31-60";
  if (bucket === "61_90") return "61-90";
  return "90+";
}

export function ArAgingClient(props: {
  clerkUserId: string;
  devRole?: "patient" | "therapist" | "supervisor" | "admin";
  initial: ArSummary | null;
}) {
  const live = useQuery(api.ar.getSummary, {
    actorClerkUserId: props.clerkUserId,
    devRole: props.devRole,
  }) as ArSummary | null | undefined;
  const summary = (live ??
    (props.initial as ArSummary | null)) as ArSummary | null;

  const [view, setView] = useState<
    "payer" | "category" | "therapist" | "snapshots"
  >("payer");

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

          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
            <Download className="mr-2 size-4" aria-hidden="true" />
            Export CSV
          </Button>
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
              drillRows.map((r) => (
                <div key={r.claimId} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="secondary">
                      {r.status.replaceAll("_", " ")}
                    </Badge>
                    <Badge variant="outline">{r.daysInAr}d</Badge>
                  </div>
                  <p className="mt-2 text-sm font-medium">
                    {money(r.outstandingCents)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    DOS:{" "}
                    {new Date(r.earliestDosUtcMs).toISOString().slice(0, 10)}
                  </p>
                  <Button asChild size="sm" variant="outline" className="mt-2">
                    <a href="/staff/billing/claims">
                      <Eye className="mr-2 size-4" aria-hidden="true" />
                      View claims
                    </a>
                  </Button>
                </div>
              ))
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
