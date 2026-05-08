import Link from "next/link";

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

export default async function StaffCapacityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { role, clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);

  const params = await searchParams;
  const daysRaw = typeof params.days === "string" ? Number(params.days) : 7;
  const days = Number.isFinite(daysRaw)
    ? Math.min(30, Math.max(1, daysRaw))
    : 7;

  const now = Date.now();
  const rangeStartUtcMs = now;
  const rangeEndUtcMs = now + days * 24 * 60 * 60 * 1000;

  const capacity = await getConvexServerClient().query(
    api.availability.getPracticeCapacity,
    {
      actorClerkUserId: clerkUserId,
      rangeStartUtcMs,
      rangeEndUtcMs,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3 capitalize">
              {role} view
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">Capacity</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {role === "therapist"
                ? "Your availability snapshot"
                : "Practice-wide availability snapshot"}{" "}
              for the next {days} days (30-minute slot count).
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Therapist capacity</CardTitle>
            <CardDescription>
              This is a scheduling precursor for the front desk. Booking rules,
              appointment holds, and waitlists come next.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {capacity.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-3 pr-4 font-medium">Therapist</th>
                      <th className="px-4 py-3 font-medium">Slots</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capacity.map((row) => (
                      <tr
                        key={row.therapistId}
                        className="border-b border-border/70"
                      >
                        <td className="py-4 pr-4">
                          <p className="font-medium">{row.displayName}</p>
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {row.availableSlots}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-md border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                No capacity data yet. Therapists need to add weekly rules under
                My availability.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
