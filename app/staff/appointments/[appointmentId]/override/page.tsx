import Link from "next/link";

import { ArrowLeft, ShieldCheck } from "lucide-react";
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
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { staffOverridePolicy } from "@/app/actions/staff-appointments";

export default async function StaffAppointmentOverridePage({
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
        <Button asChild variant="outline" className="w-fit">
          <Link href="/staff">
            <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
            Back to staff
          </Link>
        </Button>

        <div>
          <Badge variant="secondary" className="mb-3">
            Policy override
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Override cancellation policy
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Use this for illness or emergencies so late cancellations are not
            counted against the patient.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Appointment</CardTitle>
            <CardDescription>
              {appt.patientDisplayName} with {appt.therapistDisplayName}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form action={staffOverridePolicy} className="space-y-3">
              <input
                type="hidden"
                name="appointmentId"
                value={String(appt._id)}
              />
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Override reason</span>
                <textarea
                  name="reason"
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="Illness, emergency, etc."
                  required
                />
              </label>
              <Button type="submit">
                <ShieldCheck className="mr-2 size-4" aria-hidden="true" />
                Save override
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
