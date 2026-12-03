"use client";

import Link from "next/link";
import { Check, ExternalLink, Pencil, ShieldAlert, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AgentEscalationListItem } from "./escalation-card";

function safeEvidence(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function entityLink(escalation: AgentEscalationListItem) {
  if (escalation.entityType === "patient") {
    return `/staff/patients/${escalation.entityId}`;
  }
  if (escalation.entityType === "claim") {
    return `/staff/billing/claims/${escalation.entityId}`;
  }
  if (escalation.entityType === "appointment") {
    return `/staff/appointments/${escalation.entityId}/edit`;
  }
  if (escalation.entityType === "note") {
    return `/staff/notes/${escalation.entityId}`;
  }
  if (escalation.entityType === "authorization") {
    return `/staff/patients/${escalation.entityId}/authorizations`;
  }
  return null;
}

export function EvidencePanel({
  escalation,
  resolving,
  onResolve,
}: {
  escalation?: AgentEscalationListItem;
  resolving: boolean;
  onResolve: (
    decision: "approved" | "edited" | "rejected" | "escalated" | "closed",
  ) => void;
}) {
  if (!escalation) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Evidence</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Select an escalation to review the record references and choose a
          disposition.
        </CardContent>
      </Card>
    );
  }

  const evidence = safeEvidence(escalation.evidenceJson);
  const href = entityLink(escalation);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <CardTitle className="text-base">Evidence</CardTitle>
          <Badge variant="secondary">{escalation.status}</Badge>
        </div>
        <div className="space-y-1 text-sm">
          <p className="font-semibold">{escalation.summary}</p>
          <p className="text-muted-foreground">
            {escalation.recommendedAction}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-md border bg-muted/30 p-3 text-xs">
          <dl className="grid gap-2">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Entity</dt>
              <dd className="font-medium">
                {escalation.entityType}:{escalation.entityId}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Workflow</dt>
              <dd className="font-medium">{escalation.workflowKey}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Assigned role</dt>
              <dd className="font-medium">{escalation.assignedRole}</dd>
            </div>
          </dl>
        </div>

        {href ? (
          <Button asChild variant="outline" className="w-full justify-start">
            <Link href={href}>
              <ExternalLink className="size-4" aria-hidden="true" />
              Open linked record
            </Link>
          </Button>
        ) : null}

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            References
          </p>
          <pre className="max-h-56 overflow-auto rounded-md bg-muted/40 p-3 text-xs">
            {JSON.stringify(evidence, null, 2)}
          </pre>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button disabled={resolving} onClick={() => onResolve("approved")}>
            <Check className="size-4" aria-hidden="true" />
            Approve
          </Button>
          <Button
            disabled={resolving}
            variant="outline"
            onClick={() => onResolve("edited")}
          >
            <Pencil className="size-4" aria-hidden="true" />
            Edit
          </Button>
          <Button
            disabled={resolving}
            variant="outline"
            onClick={() => onResolve("escalated")}
          >
            <ShieldAlert className="size-4" aria-hidden="true" />
            Escalate
          </Button>
          <Button
            disabled={resolving}
            variant="outline"
            onClick={() => onResolve("closed")}
          >
            Close
          </Button>
          <Button
            disabled={resolving}
            variant="destructive"
            className="col-span-2"
            onClick={() => onResolve("rejected")}
          >
            <X className="size-4" aria-hidden="true" />
            Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
