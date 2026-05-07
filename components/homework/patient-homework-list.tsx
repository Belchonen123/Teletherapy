"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, Clock3 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type HomeworkItem = {
  _id: string;
  status: "not_started" | "started" | "completed";
  assignedAt: number;
  dueAt?: number;
  templateSnapshotJson: string;
  customTitle?: string;
  instructions?: string;
  aiSummaryStatus?: string;
};

type LoadResponse = { ok: true; items: HomeworkItem[] } | { error: string };

function titleFor(item: HomeworkItem) {
  try {
    const snap = JSON.parse(item.templateSnapshotJson) as { title?: string };
    return item.customTitle ?? snap.title ?? "Homework";
  } catch {
    return item.customTitle ?? "Homework";
  }
}

function statusLabel(status: HomeworkItem["status"]) {
  if (status === "completed") return "Completed";
  if (status === "started") return "In progress";
  return "Not started";
}

export function PatientHomeworkList() {
  const [items, setItems] = useState<HomeworkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const resp = await fetch("/api/homework");
        const body = (await resp.json()) as LoadResponse;
        if (!resp.ok || "error" in body)
          throw new Error("Could not load homework.");
        if (!cancelled) setItems(body.items ?? []);
      } catch (err) {
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : "Could not load homework.",
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const grouped = useMemo(() => {
    const open = items.filter((i) => i.status !== "completed");
    const done = items.filter((i) => i.status === "completed");
    return { open, done };
  }, [items]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-6">
        <div>
          <Badge variant="secondary" className="mb-3">
            Patient
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">Homework</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your therapist will assign exercises here. You can start, save
            progress, and mark completed.
          </p>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !items.length ? (
          <Card>
            <CardHeader>
              <CardTitle>No homework yet</CardTitle>
              <CardDescription>
                When your therapist assigns homework, it will appear here right
                away.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {grouped.open.length ? (
          <div className="space-y-3">
            <div className="text-sm font-semibold">To do</div>
            <div className="grid gap-4 md:grid-cols-2">
              {grouped.open.map((item) => {
                const Icon = item.status === "started" ? Clock3 : Circle;
                const due = item.dueAt
                  ? new Date(item.dueAt).toLocaleDateString()
                  : null;
                return (
                  <Card key={item._id}>
                    <CardHeader>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                          <Icon className="size-5" aria-hidden="true" />
                        </div>
                        <Badge variant="secondary">
                          {statusLabel(item.status)}
                        </Badge>
                      </div>
                      <CardTitle className="text-base">
                        {titleFor(item)}
                      </CardTitle>
                      <CardDescription>
                        Assigned{" "}
                        {new Date(item.assignedAt).toLocaleDateString()}
                        {due ? ` · Due ${due}` : ""}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Button asChild className="w-full">
                        <Link href={`/patient/homework/${item._id}`}>Open</Link>
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        ) : null}

        {grouped.done.length ? (
          <div className="space-y-3">
            <div className="text-sm font-semibold">Completed</div>
            <div className="grid gap-4 md:grid-cols-2">
              {grouped.done.slice(0, 6).map((item) => (
                <Card key={item._id}>
                  <CardHeader>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                        <CheckCircle2 className="size-5" aria-hidden="true" />
                      </div>
                      <Badge variant="secondary">Completed</Badge>
                    </div>
                    <CardTitle className="text-base">
                      {titleFor(item)}
                    </CardTitle>
                    <CardDescription>
                      Assigned {new Date(item.assignedAt).toLocaleDateString()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Button asChild variant="outline" className="w-full">
                      <Link href={`/patient/homework/${item._id}`}>View</Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
