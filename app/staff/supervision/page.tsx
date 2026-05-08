import { currentUser } from "@clerk/nextjs/server";
import {
  ArrowLeft,
  ClipboardList,
  FileCheck2,
  UserRoundCheck,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

type QueueStatus = "pending" | "approved" | "rejected";

const statuses: QueueStatus[] = ["pending", "approved", "rejected"];

function getStatus(value: string | string[] | undefined): QueueStatus {
  const raw = Array.isArray(value) ? value[0] : value;
  return statuses.includes(raw as QueueStatus) ? (raw as QueueStatus) : "pending";
}

function formatDate(value: number | null) {
  return value ? new Date(value).toLocaleDateString() : "Session date TBD";
}

function formatHours(value: number) {
  if (value < 1) return "<1h";
  return `${Math.round(value)}h`;
}

export default async function SupervisionQueuePage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string | string[] }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const params = await searchParams;
  const status = getStatus(params?.status);
  const canReview = role === "supervisor" || role === "admin";
  const queue = canReview
    ? await getConvexServerClient().query(
        api.supervision.listQueueForSupervisor,
        {
          actorClerkUserId: user.id,
          devRole,
          status,
        },
      )
    : [];

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2">
              Staff workspace
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Supervision queue
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Review associate clinician notes that need supervisor sign-off.
              Overdue reviews are highlighted against the configured review
              window.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Link>
          </Button>
        </div>

        {!canReview ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRoundCheck className="size-5" aria-hidden="true" />
                No supervisor access needed
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-6 text-muted-foreground">
              Your role can submit notes for review, but supervisor approval
              queues are only shown to supervisors and admins.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="size-5" aria-hidden="true" />
                Note reviews
              </CardTitle>
              <div className="flex flex-wrap gap-2">
                {statuses.map((item) => (
                  <Button
                    key={item}
                    asChild
                    size="sm"
                    variant={status === item ? "default" : "outline"}
                  >
                    <Link href={`/staff/supervision?status=${item}`}>
                      {item.replaceAll("_", " ")}
                    </Link>
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {queue.length ? (
                <div className="space-y-3">
                  {queue.map((review) => (
                    <div
                      key={review.reviewId}
                      className="flex flex-col gap-3 rounded-md border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold">
                            {review.patientDisplayName}
                          </p>
                          <Badge
                            variant={review.overdue ? "destructive" : "outline"}
                          >
                            {review.overdue ? "Overdue" : status}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Associate: {review.associateDisplayName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Session: {formatDate(review.sessionDate)} - Submitted{" "}
                          {formatHours(review.ageHours)} ago - Window{" "}
                          {Math.round(review.windowHours)}h
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/notes/${review.noteId}`}>
                          <FileCheck2 className="size-4" aria-hidden="true" />
                          Open note
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
                  No {status.replaceAll("_", " ")} supervision reviews.
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
