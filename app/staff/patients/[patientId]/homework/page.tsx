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
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { StaffHomeworkPanel } from "@/components/homework/staff-homework-panel";

export default async function StaffPatientHomeworkPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const { patientId } = await props.params;

  const convex = getConvexServerClient();
  const items = await convex.query(api.homework.listForTherapist, {
    actorClerkUserId: clerkUserId,
    patientId: patientId as Id<"patients">,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Patient homework
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Review completion patterns and AI summaries ahead of the session.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/patients">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Assignments</CardTitle>
            <CardDescription>
              Completed items can generate an AI summary (BAA-gated).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StaffHomeworkPanel
              clerkUserId={clerkUserId}
              patientId={patientId as Id<"patients">}
              items={items ?? []}
            />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
