import Link from "next/link";

import { AlertTriangle, ArrowLeft, PhoneCall } from "lucide-react";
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
import { requireRole } from "@/lib/auth/server";

export default async function RunningLatePage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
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

  const { appointmentId } = await params;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-2xl space-y-5">
        <Badge variant="secondary" className="w-fit">
          Appointment tool
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight">Running late</h1>
        <p className="text-sm text-muted-foreground">
          This path is wired in the UI now. In later prompts we will connect it
          to real-time therapist notifications.
        </p>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="size-4" aria-hidden="true" />
              What happens next
            </CardTitle>
            <CardDescription>
              For now, use the clinic contact method provided at intake.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              We will add a one-tap late notice that pings the therapist and
              updates the staff dashboard.
            </p>
            <Button variant="outline" className="w-full" disabled>
              <PhoneCall className="mr-2 size-4" aria-hidden="true" />
              Send late notice (coming soon)
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link href={`/patient/appointments/${appointmentId}/confirmed`}>
                <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
                Back to confirmation
              </Link>
            </Button>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
