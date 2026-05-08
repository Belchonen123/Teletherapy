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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { WeeklyAvailabilityGrid } from "@/components/availability/weekly-availability-grid";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  createAvailabilityOneOffBlock,
  createAvailabilityVacationBlock,
  saveWeeklyAvailabilityRule,
  updateTherapistAvailabilityPreferences,
} from "@/app/actions/availability";

export default async function StaffAvailabilityPage() {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const devRole = await getDevRoleOverride();

  const convex = getConvexServerClient();
  const availability = await convex.query(api.availability.listForTherapist, {
    actorClerkUserId: clerkUserId,
    devRole,
  });

  if (!availability) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Availability is not available for this account.
      </main>
    );
  }

  type AvailabilityDoc = Doc<"therapistAvailability">;
  type WeeklyRuleDoc = AvailabilityDoc & { kind: "weekly_rule" };

  const weeklyRules = (availability.items as AvailabilityDoc[])
    .filter((item): item is WeeklyRuleDoc => item.kind === "weekly_rule")
    .map((item) => ({
      _id: String(item._id),
      kind: "weekly_rule" as const,
      timezone: item.timezone,
      weekday: item.weekday ?? 0,
      startMinuteLocal: item.startMinuteLocal ?? 0,
      endMinuteLocal: item.endMinuteLocal ?? 0,
      status: item.status,
      visitTypes: item.visitTypes,
      note: item.note,
    }));

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Availability
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Manage weekly rules and one-off blocks. We store in UTC and render
              in your timezone with DST-correct conversion.
            </p>
            <p className="mt-1 text-sm font-medium text-foreground">
              Editing: {availability.therapistName}
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/staff">Back</Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Preferences</CardTitle>
            <CardDescription>
              Timezone and buffer time apply to availability rendering and
              bookable slot spacing.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={updateTherapistAvailabilityPreferences}
              className="grid gap-4 sm:grid-cols-3"
            >
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="timezone">Timezone (IANA)</Label>
                <Input
                  id="timezone"
                  name="timezone"
                  defaultValue={availability.timezone}
                  placeholder="America/New_York"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bufferMinutes">Buffer minutes</Label>
                <Input
                  id="bufferMinutes"
                  name="bufferMinutes"
                  type="number"
                  min={0}
                  max={60}
                  step={5}
                  defaultValue={availability.bufferMinutes}
                />
              </div>
              <div className="sm:col-span-3">
                <Button type="submit">Save preferences</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <WeeklyAvailabilityGrid
          timezone={availability.timezone}
          bufferMinutes={availability.bufferMinutes}
          rules={weeklyRules}
          onSaveRule={saveWeeklyAvailabilityRule}
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>One-off block</CardTitle>
              <CardDescription>
                Block a specific time window (out of office, meeting, etc.).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                action={createAvailabilityOneOffBlock}
                className="space-y-4"
              >
                <input
                  type="hidden"
                  name="timezone"
                  value={availability.timezone}
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="grid gap-2 sm:col-span-1">
                    <Label htmlFor="dateLocal">Date</Label>
                    <Input
                      id="dateLocal"
                      name="dateLocal"
                      placeholder="YYYY-MM-DD"
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="startTimeLocal">Start</Label>
                    <Input
                      id="startTimeLocal"
                      name="startTimeLocal"
                      placeholder="09:00"
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="endTimeLocal">End</Label>
                    <Input
                      id="endTimeLocal"
                      name="endTimeLocal"
                      placeholder="12:00"
                      required
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="note">Note</Label>
                  <Textarea
                    id="note"
                    name="note"
                    rows={2}
                    placeholder="Optional note"
                  />
                </div>
                <Button type="submit" variant="outline">
                  Create block
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Vacation mode</CardTitle>
              <CardDescription>
                Blocks a date range. Patient notifications will be wired when
                appointment messaging is enabled.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                action={createAvailabilityVacationBlock}
                className="space-y-4"
              >
                <input
                  type="hidden"
                  name="timezone"
                  value={availability.timezone}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="startDateLocal">Start date</Label>
                    <Input
                      id="startDateLocal"
                      name="startDateLocal"
                      placeholder="YYYY-MM-DD"
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="endDateLocal">End date</Label>
                    <Input
                      id="endDateLocal"
                      name="endDateLocal"
                      placeholder="YYYY-MM-DD"
                      required
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="noteVacation">Note</Label>
                  <Textarea
                    id="noteVacation"
                    name="note"
                    rows={2}
                    placeholder="Vacation, conference, etc."
                  />
                </div>
                <Button type="submit" variant="destructive">
                  Block date range
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
