"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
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

type Entry = {
  _id: Id<"waitlistEntries">;
  patientId: Id<"patients">;
  clerkUserId: string;
  therapistId?: Id<"therapists">;
  priority: number;
  status: "active" | "offered" | "booked" | "cancelled";
  note?: string;
  createdAt: number;
  updatedAt: number;
};

export function AdminWaitlistClient({
  clerkUserId,
  initialEntries,
}: {
  clerkUserId: string;
  initialEntries: Entry[];
}) {
  const entries: Entry[] =
    useQuery(api.waitlist.adminList, {
      actorClerkUserId: clerkUserId,
      status: "active",
    }) ?? initialEntries;
  const setPriority = useMutation(api.waitlist.adminSetPriority);

  const [status, setStatus] = useState<{
    kind: "idle" | "ok" | "error";
    message?: string;
  }>({ kind: "idle" });

  async function bump(entry: Entry, delta: number) {
    setStatus({ kind: "idle" });
    try {
      await setPriority({
        actorClerkUserId: clerkUserId,
        entryId: entry._id,
        priority: Math.max(0, entry.priority + delta),
      });
      setStatus({ kind: "ok", message: "Updated." });
    } catch (err) {
      setStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Failed to update.",
      });
    }
  }

  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground">Admin</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Waitlist</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          Reorder for clinical priority. Lower number means higher priority.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active entries</CardTitle>
          <CardDescription>{entries.length} waiting</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No one is waiting right now.
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry._id}
                className="flex flex-col gap-3 rounded-md border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {entry.clerkUserId}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Priority {entry.priority}
                  </p>
                  {entry.note ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {entry.note}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void bump(entry, -10)}
                  >
                    <ArrowUp className="mr-2 size-4" aria-hidden="true" />
                    Bump
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void bump(entry, 10)}
                  >
                    <ArrowDown className="mr-2 size-4" aria-hidden="true" />
                    Lower
                  </Button>
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-muted-foreground">Set</Label>
                    <PriorityInput
                      value={entry.priority}
                      onSave={(value) =>
                        setPriority({
                          actorClerkUserId: clerkUserId,
                          entryId: entry._id,
                          priority: value,
                        })
                          .then(() =>
                            setStatus({ kind: "ok", message: "Updated." }),
                          )
                          .catch((err) =>
                            setStatus({
                              kind: "error",
                              message:
                                err instanceof Error ? err.message : "Failed.",
                            }),
                          )
                      }
                    />
                  </div>
                </div>
              </div>
            ))
          )}
          {status.kind !== "idle" ? (
            <p
              className={`text-sm ${status.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
            >
              {status.message}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

function PriorityInput({
  value,
  onSave,
}: {
  value: number;
  onSave: (value: number) => void;
}) {
  const [local, setLocal] = useState(String(value));
  const parsed = Number(local);
  const valid = Number.isFinite(parsed) && parsed >= 0;

  return (
    <div className="flex items-center gap-2">
      <Input
        className="h-8 w-24"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        inputMode="numeric"
        aria-label="Priority"
      />
      <Button
        size="sm"
        className="h-8"
        disabled={!valid}
        onClick={() => onSave(Math.floor(parsed))}
      >
        Save
      </Button>
    </div>
  );
}
