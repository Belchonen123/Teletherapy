import Link from "next/link";

import { ArrowLeft, CalendarClock, Save, Video } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { staffUpdateAppointment } from "@/app/actions/staff-appointments";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

function toDateTimeLocal(value: number) {
  const date = new Date(value);
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export default async function StaffAppointmentEditPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { appointmentId } = await params;
  const convex = getConvexServerClient();
  const appt = await convex.query(api.staffAppointments.getByIdForStaff, {
    actorClerkUserId: userId,
    appointmentId: appointmentId as Id<"appointments">,
  });

  if (!appt) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Appointment not found.
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="outline" className="w-fit">
            <Link href={`/staff/patients/${String(appt.patientId)}`}>
              <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
              Back to chart
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-fit">
            <Link href={`/staff/session/${String(appt._id)}`}>
              <Video className="mr-2 size-4" aria-hidden="true" />
              Join visit
            </Link>
          </Button>
        </div>

        <div>
          <Badge variant="secondary" className="mb-3">
            Appointment
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Edit appointment
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Update schedule, visit type, modality, and status for this patient
            visit.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-5" aria-hidden="true" />
              {appt.patientDisplayName}
            </CardTitle>
            <CardDescription>
              Assigned therapist: {appt.therapistDisplayName}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={staffUpdateAppointment} className="space-y-5">
              <input
                type="hidden"
                name="appointmentId"
                value={String(appt._id)}
              />
              <input
                type="hidden"
                name="patientId"
                value={String(appt.patientId)}
              />

              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="startsAtLocal">Start time</Label>
                  <Input
                    id="startsAtLocal"
                    name="startsAtLocal"
                    type="datetime-local"
                    defaultValue={toDateTimeLocal(appt.startsAt)}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="durationMinutes">Duration</Label>
                  <Input
                    id="durationMinutes"
                    name="durationMinutes"
                    type="number"
                    min={15}
                    max={180}
                    step={5}
                    defaultValue={appt.durationMinutes}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <label className="grid gap-2 text-sm">
                  <span className="font-medium">Modality</span>
                  <select
                    name="modality"
                    defaultValue={appt.modality}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="telehealth">Telehealth</option>
                    <option value="in_person">In person</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm">
                  <span className="font-medium">Visit type</span>
                  <select
                    name="visitType"
                    defaultValue={appt.visitType}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="initial">Initial</option>
                    <option value="individual">Individual</option>
                    <option value="family">Family</option>
                    <option value="group">Group</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm">
                  <span className="font-medium">Status</span>
                  <select
                    name="status"
                    defaultValue={appt.status}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="no_show">No show</option>
                  </select>
                </label>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="note">Internal note</Label>
                <Textarea
                  id="note"
                  name="note"
                  rows={3}
                  placeholder="Optional reason for this schedule change."
                />
              </div>

              <Button type="submit">
                <Save className="mr-2 size-4" aria-hidden="true" />
                Save appointment
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
