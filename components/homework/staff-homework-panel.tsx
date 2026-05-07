"use client";

import { useState } from "react";
import { useAction } from "convex/react";
import { Loader2, Sparkles } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Item = {
  _id: string;
  patientId: string;
  status: "not_started" | "started" | "completed";
  assignedAt: number;
  completedAt?: number;
  dueAt?: number;
  templateSnapshotJson: string;
  aiSummaryStatus?: string;
  aiSummary?: string;
};

function titleFromSnapshot(item: Item) {
  try {
    const snap = JSON.parse(item.templateSnapshotJson) as { title?: string };
    return snap.title ?? "Homework";
  } catch {
    return "Homework";
  }
}

export function StaffHomeworkPanel({
  clerkUserId,
  items,
}: {
  clerkUserId: string;
  items: Item[];
}) {
  const generate = useAction(api.homework.generateAiSummary);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No homework assignments yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {items.map((item) => {
        const title = titleFromSnapshot(item);
        const completed = item.status === "completed";
        const canSummarize =
          completed &&
          (!item.aiSummary || item.aiSummaryStatus !== "generated");
        return (
          <div key={item._id} className="rounded-md border border-border p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold">{title}</p>
                  <Badge variant="secondary">{item.status}</Badge>
                  {item.dueAt ? (
                    <span className="text-xs text-muted-foreground">
                      Due {new Date(item.dueAt).toLocaleDateString()}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Assigned {new Date(item.assignedAt).toLocaleDateString()}
                  {item.completedAt
                    ? ` · Completed ${new Date(item.completedAt).toLocaleDateString()}`
                    : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canSummarize || busyId === item._id}
                  onClick={async () => {
                    setError(null);
                    setBusyId(item._id);
                    try {
                      await generate({
                        actorClerkUserId: clerkUserId,
                        assignmentId: item._id as Id<"homeworkAssignments">,
                      });
                    } catch (e) {
                      setError(
                        e instanceof Error ? e.message : "AI summary failed.",
                      );
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  {busyId === item._id ? (
                    <Loader2
                      className="mr-2 size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Sparkles className="mr-2 size-4" aria-hidden="true" />
                  )}
                  AI summary
                </Button>
              </div>
            </div>

            {item.aiSummary ? (
              <pre className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">
                {item.aiSummary}
              </pre>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
