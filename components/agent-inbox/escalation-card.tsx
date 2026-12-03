"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AgentEscalationListItem = {
  _id: string;
  workerSlug: string;
  workflowKey: string;
  entityType: string;
  entityId: string;
  riskClass:
    | "clinical"
    | "identity"
    | "billing"
    | "coverage"
    | "legal"
    | "technical"
    | "compliance";
  urgency: "routine" | "same_day" | "urgent";
  summary: string;
  recommendedAction: string;
  status:
    | "open"
    | "in_review"
    | "approved"
    | "edited"
    | "rejected"
    | "escalated"
    | "closed";
  assignedRole: string;
  assignedClerkUserId?: string;
  dueAt?: number;
  createdAt: number;
  evidenceJson: string;
};

function formatAge(createdAt: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function formatDue(dueAt?: number) {
  if (!dueAt) return "No due time";
  const minutes = Math.round((dueAt - Date.now()) / 60000);
  if (minutes < 0) return "Overdue";
  if (minutes < 60) return `Due ${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Due ${hours}h`;
  return `Due ${Math.round(hours / 24)}d`;
}

function urgencyClass(urgency: AgentEscalationListItem["urgency"]) {
  if (urgency === "urgent") {
    return "border-red-200 bg-red-50 text-red-700";
  }
  if (urgency === "same_day") {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  return "border-slate-200 bg-slate-50 text-slate-700";
}

export function EscalationCard({
  escalation,
  selected,
  onSelect,
}: {
  escalation: AgentEscalationListItem;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onSelect}
      className={cn(
        "h-auto w-full justify-start rounded-md border bg-background p-3 text-left hover:bg-muted/50",
        selected && "border-primary bg-primary/5",
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={urgencyClass(escalation.urgency)}>
            {escalation.urgency.replace("_", " ")}
          </Badge>
          <Badge variant="secondary">{escalation.workerSlug}</Badge>
          <Badge variant="outline">{escalation.riskClass}</Badge>
        </div>
        <p className="line-clamp-2 text-sm font-semibold leading-5">
          {escalation.summary}
        </p>
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span>{formatAge(escalation.createdAt)} old</span>
          <span>{formatDue(escalation.dueAt)}</span>
          <span>{escalation.workflowKey}</span>
        </div>
      </div>
    </Button>
  );
}
