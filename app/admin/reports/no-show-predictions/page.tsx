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
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function AdminNoShowPredictionReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { clerkUserId } = await requireRole(["admin", "supervisor"]);
  const params = await searchParams;
  const lookback = typeof params.days === "string" ? Number(params.days) : 90;
  const lookbackDays = Number.isFinite(lookback) ? lookback : 90;

  const report = await getConvexServerClient().query(
    api.noShowPredictions.performanceSummary,
    {
      actorClerkUserId: clerkUserId,
      lookbackDays,
    },
  );

  if (!report) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Not authorized.
      </main>
    );
  }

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
              No-show prediction performance
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Lookback window: {report.lookbackDays} days. Threshold:{" "}
              {Math.round(report.threshold * 100)}%.
            </p>
          </div>
          <Button asChild variant="outline" className="w-fit">
            <Link href="/admin">Back to admin</Link>
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Base no-show rate</CardTitle>
              <CardDescription>
                Observed rate in scored outcomes
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">
                {typeof report.baseRate === "number"
                  ? `${Math.round(report.baseRate * 100)}%`
                  : "—"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {report.noShows} no-shows out of {report.total} outcomes with a
                saved prediction.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Flagged precision</CardTitle>
              <CardDescription>
                How often high risk was actually a no-show
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">
                {typeof report.precision === "number"
                  ? `${Math.round(report.precision * 100)}%`
                  : "—"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {report.flaggedCount} appointments flagged.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recall</CardTitle>
              <CardDescription>
                Share of no-shows caught by high-risk flag
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">
                {typeof report.recall === "number"
                  ? `${Math.round(report.recall * 100)}%`
                  : "—"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                No-shows not flagged: {report.notFlaggedNoShows}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Brier score</CardTitle>
              <CardDescription>Lower is better calibration</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">
                {typeof report.brier === "number"
                  ? report.brier.toFixed(3)
                  : "—"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Uses predictions vs. observed no-show outcomes.
              </p>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
