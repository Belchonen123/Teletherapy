"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Download, Eye } from "lucide-react";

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

  const payers = useMemo(() => {
    const byPayer = summary?.byPayer ?? {};
    return Object.keys(byPayer).sort((a, b) => a.localeCompare(b));
  }, [summary?.byPayer]);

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
          <p className="text-sm font-semibold">A/R by payer</p>
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
            <Download className="mr-2 size-4" aria-hidden="true" />
            Export CSV
          </Button>
        </div>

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
                    {(["0_30", "31_60", "61_90", "90_plus"] as const).map(
                      (b) => {
                        const cell = item.buckets[b];
                        const isRisk =
                          b === "90_plus" && item.timelyRiskCount > 0;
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
                              <div className="font-semibold">
                                {money(cell.dollarsCents)}
                              </div>
                            </button>
                          </td>
                        );
                      },
                    )}
                    <td className="py-2 pr-2">
                      <Badge
                        variant={item.timelyRiskCount ? "secondary" : "outline"}
                      >
                        {item.timelyRiskCount}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
