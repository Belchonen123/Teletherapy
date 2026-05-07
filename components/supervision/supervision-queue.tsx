"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { AlertTriangle, Clock, FileText } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

type Row = {
  reviewId: string;
  noteId: string;
  patientId: string;
  patientDisplayName: string;
  sessionId: string;
  sessionDate: number | null;
  associateTherapistId: string;
  associateDisplayName: string;
  status: string;
  submittedAt: number;
  ageHours: number;
  windowHours: number;
  overdue: boolean;
};

export function SupervisionQueue({ clerkUserId }: { clerkUserId: string }) {
  const rows = useQuery(api.supervision.listQueueForSupervisor, {
    actorClerkUserId: clerkUserId,
    status: "pending",
  }) as Row[] | undefined;

  const [commentByReviewId, setCommentByReviewId] = useState<
    Record<string, string>
  >({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ordered = useMemo(
    () => (rows ?? []).slice().sort((a, b) => b.ageHours - a.ageHours),
    [rows],
  );

  async function approve(reviewId: string) {
    setError(null);
    setBusy(reviewId);
    try {
      const resp = await fetch("/api/supervision/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewId,
          comments: commentByReviewId[reviewId],
        }),
      });
      const body = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(body.error ?? "Approve failed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Approve failed.");
    } finally {
      setBusy(null);
    }
  }

  async function reject(reviewId: string) {
    setError(null);
    setBusy(reviewId);
    try {
      const comments = (commentByReviewId[reviewId] ?? "").trim();
      const resp = await fetch("/api/supervision/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId, comments }),
      });
      const body = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(body.error ?? "Reject failed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reject failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pending note sign-offs</CardTitle>
        <CardDescription>
          Queue is ordered by age. Overdue items are flagged based on each
          associate’s configured window (default 72h).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {!ordered?.length ? (
          <p className="text-sm text-muted-foreground">
            No pending supervision notes.
          </p>
        ) : null}

        {(ordered ?? []).map((row) => (
          <div
            key={row.reviewId}
            className="rounded-md border border-border p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={row.overdue ? "destructive" : "secondary"}>
                    {row.overdue ? "Overdue" : "Pending"}
                  </Badge>
                  <p className="text-sm font-semibold">
                    {row.patientDisplayName}
                  </p>
                  <span className="text-xs text-muted-foreground">
                    Associate: {row.associateDisplayName}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Submitted {new Date(row.submittedAt).toLocaleString()} · Age{" "}
                  {Math.round(row.ageHours)}h · Window {row.windowHours}h
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/staff/notes/${row.noteId}`}>
                    <FileText className="mr-2 size-4" aria-hidden="true" />
                    Open note
                  </Link>
                </Button>
              </div>
            </div>

            {row.overdue ? (
              <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4" aria-hidden="true" />
                  <span>Overdue for supervision sign-off.</span>
                </div>
              </div>
            ) : null}

            <div className="mt-3 grid gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Clock className="size-4" aria-hidden="true" />
                Supervisor comments (associate-only)
              </div>
              <Textarea
                rows={3}
                value={commentByReviewId[row.reviewId] ?? ""}
                onChange={(e) =>
                  setCommentByReviewId((m) => ({
                    ...m,
                    [row.reviewId]: e.target.value,
                  }))
                }
                placeholder="Comments for revision, or optional note before co-signing…"
              />
            </div>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Button
                disabled={busy === row.reviewId}
                onClick={() => void approve(row.reviewId)}
              >
                {busy === row.reviewId ? "Working…" : "Approve + co-sign"}
              </Button>
              <Button
                variant="outline"
                disabled={
                  busy === row.reviewId ||
                  !(commentByReviewId[row.reviewId] ?? "").trim()
                }
                onClick={() => void reject(row.reviewId)}
              >
                Request revisions
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
