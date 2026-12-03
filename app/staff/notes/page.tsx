import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardPenLine,
  FileText,
  UserRound,
} from "lucide-react";

import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

function formatDateTime(value?: number | null) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function dueLabel(dueAt: number) {
  const hours = Math.round((dueAt - Date.now()) / 3600000);
  if (hours < 0) return `${Math.abs(hours)}h overdue`;
  if (hours < 24) return `Due in ${hours}h`;
  return `Due in ${Math.ceil(hours / 24)}d`;
}

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

export default async function StaffNotesPage() {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const convex = getConvexServerClient();
  const rows = await convex.query(api.notes.getPendingForTherapist, {
    actorClerkUserId: userId,
  });
  const now = Date.now();
  const overdue = rows.filter((row) => row.dueAt < now).length;
  const dueSoon = rows.filter(
    (row) => row.dueAt >= now && row.dueAt <= now + 24 * 3600000,
  ).length;
  const drafts = rows.filter((row) => row.status === "draft").length;
  const pendingSignature = rows.filter(
    (row) => row.status === "pending_signature",
  ).length;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <ClipboardPenLine className="size-5" aria-hidden="true" />
              <Badge variant="secondary">Documentation queue</Badge>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">Notes</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Outstanding clinical documentation after visits. Use this queue to
              finish drafts, sign notes, and clear paperwork before billing or
              audits.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </header>

        <section className="grid gap-3 md:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Open paperwork</p>
              <p className="mt-1 text-2xl font-semibold">{rows.length}</p>
            </CardContent>
          </Card>
          <Card className={overdue ? "border-destructive/40" : ""}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Overdue</p>
              <p className="mt-1 text-2xl font-semibold">{overdue}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Due within 24h</p>
              <p className="mt-1 text-2xl font-semibold">{dueSoon}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Needs signature</p>
              <p className="mt-1 text-2xl font-semibold">{pendingSignature}</p>
            </CardContent>
          </Card>
        </section>

        <Card>
          <CardHeader>
            <CardTitle>Outstanding visit documentation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!rows.length ? (
              <div className="rounded-md border border-dashed p-5">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  No outstanding notes or paperwork.
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Completed and signed notes are cleared from this work queue.
                </p>
              </div>
            ) : (
              rows.map((row) => {
                const isOverdue = row.dueAt < now || row.status === "overdue";
                return (
                  <div
                    key={String(row.noteId)}
                    className="rounded-md border border-border p-4"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">
                            {row.patientDisplayName}
                          </p>
                          <Badge
                            variant={isOverdue ? "destructive" : "secondary"}
                          >
                            {isOverdue ? "overdue" : dueLabel(row.dueAt)}
                          </Badge>
                          <Badge variant="outline">
                            {statusLabel(row.status)}
                          </Badge>
                        </div>
                        <div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                          <p className="flex items-center gap-1">
                            <CalendarClock
                              className="size-4"
                              aria-hidden="true"
                            />
                            Visit: {formatDateTime(row.sessionDate)}
                          </p>
                          <p className="flex items-center gap-1">
                            <AlertTriangle
                              className="size-4"
                              aria-hidden="true"
                            />
                            Due: {formatDateTime(row.dueAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button asChild>
                          <Link href={`/staff/notes/${String(row.noteId)}`}>
                            <FileText
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Open note
                          </Link>
                        </Button>
                        <Button asChild variant="outline">
                          <Link
                            href={`/staff/patients/${String(row.patientId)}`}
                          >
                            <UserRound
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Chart
                          </Link>
                        </Button>
                        {row.appointmentId ? (
                          <Button asChild variant="outline">
                            <Link
                              href={`/staff/appointments/${String(
                                row.appointmentId,
                              )}/edit`}
                            >
                              Visit
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground">
          Drafts: {drafts}. Pending signature: {pendingSignature}. Signed notes
          are not shown here.
        </p>
      </section>
    </main>
  );
}
