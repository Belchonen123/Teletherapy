"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function TranscriptSearch({
  actorClerkUserId,
  patientId,
}: {
  actorClerkUserId: string;
  patientId: Id<"patients">;
}) {
  const [q, setQ] = useState("");
  const query = q.trim();

  const rawResults = useQuery(
    api.transcripts.searchSegmentsByPatient,
    query ? { actorClerkUserId, patientId, q: query } : "skip",
  );
  const results = useMemo(() => rawResults ?? [], [rawResults]);

  const items = useMemo(() => results.slice(0, 25), [results]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search transcript excerpts..."
          className="pl-9"
        />
      </div>

      <div className="space-y-2">
        {query && items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No matches found.</p>
        ) : null}
        {items.map((r) => (
          <div
            key={`${String(r.sessionId)}:${String(r.createdAt)}`}
            className="rounded-md border p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">
                {r.speakerLabel}
              </p>
              <p className="text-xs text-muted-foreground">
                {new Date(r.createdAt).toLocaleString()}
              </p>
            </div>
            <p className={cn("mt-2 text-sm leading-6")}>{r.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
