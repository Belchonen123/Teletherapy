import Link from "next/link";

import { BarChart3 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

type CancellationReasonRow = {
  reason: string;
  count: number;
};

export default async function AdminCancellationReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { clerkUserId } = await requireRole("admin");
  const params = await searchParams;
  const lookback = typeof params.days === "string" ? Number(params.days) : 90;
  const lookbackDays = Number.isFinite(lookback) ? lookback : 90;

  const report = await getConvexServerClient().query(
    api.reports.cancellationReasonsSummary,
    {
      actorClerkUserId: clerkUserId,
      lookbackDays,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <BarChart3 className="size-4" aria-hidden="true" />
              Admin report
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Cancellation reasons
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Aggregated across the practice for the last {report.lookbackDays}{" "}
              days.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/admin">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
            <CardDescription>
              Total cancellation events: {report.total}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {report.rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-3 pr-4 font-medium">Reason</th>
                      <th className="px-4 py-3 font-medium">Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(report.rows as CancellationReasonRow[]).map((row) => (
                      <tr
                        key={row.reason}
                        className="border-b border-border/70"
                      >
                        <td className="py-4 pr-4">
                          <p className="font-medium">{row.reason}</p>
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {row.count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-md border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                No cancellation events found in this window.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
