import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { ClipboardCheck } from "lucide-react";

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
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SessionHandoffClient } from "./ui";

export default async function SessionHandoffPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const { appointmentId } = await params;
  const convex = getConvexServerClient();

  const data = await convex.query(api.handoff.getForAppointment, {
    actorClerkUserId: userId,
    appointmentId: appointmentId as Id<"appointments">,
  });
  if (!data) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-sm text-muted-foreground sm:px-6">
        Handoff not available.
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
              <ClipboardCheck className="size-4" aria-hidden="true" />
              Session complete
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Post-session handoff
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Finish notes, billing, and follow-ups without leaving loose ends.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Checklist</CardTitle>
            <CardDescription>
              Must-do items keep documentation and billing consistent.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SessionHandoffClient
              clerkUserId={userId}
              appointmentId={appointmentId as Id<"appointments">}
              initial={data}
            />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
