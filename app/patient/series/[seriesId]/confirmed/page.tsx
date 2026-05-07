import Link from "next/link";

import { CalendarCheck, ListChecks } from "lucide-react";
import { DateTime } from "luxon";
import { auth } from "@clerk/nextjs/server";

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

export default async function SeriesConfirmedPage({
  params,
}: {
  params: Promise<{ seriesId: string }>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { seriesId } = await params;
  const convex = getConvexServerClient();
  const summary = await convex.query(api.series.getSeriesSummaryForActor, {
    actorClerkUserId: userId,
    seriesId,
  });

  if (!summary) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Series not found.
      </main>
    );
  }

  const tz = summary.timezone;
  const upcoming = summary.appointments
    .filter((a) => a.status === "scheduled")
    .slice(0, 24)
    .map((a) => {
      const start = DateTime.fromMillis(a.startsAt, { zone: "utc" }).setZone(
        tz,
      );
      return `${start.toFormat("ccc, LLL d")} · ${start.toFormat("h:mm a")}`;
    });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div>
          <Badge
            variant="secondary"
            className="mb-3 inline-flex items-center gap-2"
          >
            <CalendarCheck className="size-4" aria-hidden="true" />
            Recurring series confirmed
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Your series is booked.
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            We sent a single confirmation with all dates and a calendar invite.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Series details</CardTitle>
            <CardDescription>
              {summary.therapistDisplayName} · {summary.visitType} ·{" "}
              {summary.modality}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p className="inline-flex items-center gap-2">
              <ListChecks className="size-4" aria-hidden="true" />
              {
                summary.appointments.filter((a) => a.status === "scheduled")
                  .length
              }{" "}
              scheduled sessions · Timezone {tz}
            </p>
            <div className="rounded-md border border-border bg-muted/20 p-3">
              {upcoming.length ? (
                <ul className="list-disc pl-5">
                  {upcoming.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p>No upcoming sessions found.</p>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 sm:grid-cols-2">
          <Button asChild variant="outline">
            <Link href="/patient/appointments">View appointments</Link>
          </Button>
          <Button asChild>
            <Link href="/account">Back to home</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
