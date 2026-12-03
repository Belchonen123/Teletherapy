"use client";

import { useMemo, useState, useTransition } from "react";
import { useMutation } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  EscalationCard,
  type AgentEscalationListItem,
} from "@/components/agent-inbox/escalation-card";
import { EvidencePanel } from "@/components/agent-inbox/evidence-panel";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

const statusFilters = ["open", "in_review"] as const;
const urgencyFilters = ["urgent", "same_day", "routine"] as const;

export function AgentInboxUi({
  actorClerkUserId,
  initialEscalations,
}: {
  actorClerkUserId: string;
  initialEscalations: AgentEscalationListItem[];
}) {
  const [items, setItems] = useState(initialEscalations);
  const [selectedId, setSelectedId] = useState(initialEscalations[0]?._id);
  const [status, setStatus] = useState<(typeof statusFilters)[number] | "all">(
    "all",
  );
  const [urgency, setUrgency] = useState<
    (typeof urgencyFilters)[number] | "all"
  >("all");
  const [worker, setWorker] = useState<string>("all");
  const [isPending, startTransition] = useTransition();
  const resolveEscalation = useMutation(api.agentEscalations.resolve);

  const workers = useMemo(
    () => Array.from(new Set(items.map((item) => item.workerSlug))).sort(),
    [items],
  );

  const filtered = items.filter((item) => {
    if (status !== "all" && item.status !== status) return false;
    if (urgency !== "all" && item.urgency !== urgency) return false;
    if (worker !== "all" && item.workerSlug !== worker) return false;
    return true;
  });

  const selected =
    filtered.find((item) => item._id === selectedId) ?? filtered[0];

  function resolveSelected(
    decision: "approved" | "edited" | "rejected" | "escalated" | "closed",
  ) {
    if (!selected) return;
    const id = selected._id;
    startTransition(async () => {
      setItems((current) => current.filter((item) => item._id !== id));
      await resolveEscalation({
        actorClerkUserId,
        id: id as Id<"agentEscalations">,
        decision,
        note: `Resolved from Agent Inbox as ${decision}.`,
      });
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_360px]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <FilterGroup
            label="Status"
            value={status}
            values={["all", ...statusFilters]}
            onChange={(value) => setStatus(value as typeof status)}
          />
          <FilterGroup
            label="Urgency"
            value={urgency}
            values={["all", ...urgencyFilters]}
            onChange={(value) => setUrgency(value as typeof urgency)}
          />
          <FilterGroup
            label="Worker"
            value={worker}
            values={["all", ...workers]}
            onChange={setWorker}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-base">Escalations</CardTitle>
          <Badge variant="secondary">{filtered.length}</Badge>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <div className="rounded-md border border-dashed bg-muted/30 p-6 text-sm text-muted-foreground">
              No escalations match the current filters.
            </div>
          ) : (
            <div className="space-y-2">
              {filtered.map((item) => (
                <EscalationCard
                  key={item._id}
                  escalation={item}
                  selected={item._id === selected?._id}
                  onSelect={() => setSelectedId(item._id)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <EvidencePanel
        escalation={selected}
        resolving={isPending}
        onResolve={resolveSelected}
      />
    </div>
  );
}

function FilterGroup({
  label,
  value,
  values,
  onChange,
}: {
  label: string;
  value: string;
  values: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap gap-2">
        {values.map((item) => (
          <Button
            key={item}
            type="button"
            size="sm"
            variant={value === item ? "default" : "outline"}
            onClick={() => onChange(item)}
          >
            {item.replace("_", " ")}
          </Button>
        ))}
      </div>
    </div>
  );
}
