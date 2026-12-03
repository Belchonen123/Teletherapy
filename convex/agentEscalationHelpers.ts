import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { insertAgentCost } from "./agentCostHelpers";

type RiskClass =
  | "clinical"
  | "identity"
  | "billing"
  | "coverage"
  | "legal"
  | "technical"
  | "compliance";

type Urgency = "routine" | "same_day" | "urgent";

export async function createAgentEscalation(
  ctx: MutationCtx,
  args: {
    workerSlug: string;
    workflowKey: string;
    entityType: string;
    entityId: string;
    riskClass: RiskClass;
    urgency: Urgency;
    summary: string;
    evidenceJson: string;
    recommendedAction: string;
    assignedRole: string;
    assignedClerkUserId?: string;
    dueAt?: number;
    sourceAlertRef?: string;
    createdAt?: number;
  },
): Promise<Id<"agentEscalations">> {
  const now = args.createdAt ?? Date.now();
  const escalationId = await ctx.db.insert("agentEscalations", {
    workerSlug: args.workerSlug,
    workflowKey: args.workflowKey,
    entityType: args.entityType,
    entityId: args.entityId,
    riskClass: args.riskClass,
    urgency: args.urgency,
    summary: args.summary.slice(0, 1200),
    evidenceJson: args.evidenceJson.slice(0, 20000),
    recommendedAction: args.recommendedAction.slice(0, 1200),
    status: "open",
    assignedRole: args.assignedRole,
    assignedClerkUserId: args.assignedClerkUserId,
    dueAt: args.dueAt,
    sourceAlertRef: args.sourceAlertRef,
    createdAt: now,
    updatedAt: now,
  });

  const actionId = await ctx.db.insert("agentActions", {
    workerSlug: args.workerSlug,
    workflowKey: args.workflowKey,
    actionType: "escalation",
    costCents: 0,
    outcome: "escalated",
    entityType: args.entityType,
    entityId: args.entityId,
    escalationId,
    outputSummary: args.summary.slice(0, 1000),
    createdAt: now,
  });
  await insertAgentCost(ctx, {
    workerSlug: args.workerSlug,
    workflowKey: args.workflowKey,
    entityType: args.entityType,
    entityId: args.entityId,
    actionId,
    costCents: 0,
    outcome: "human_review",
    createdAt: now,
  });

  await ctx.db.insert("memoryEpisodic", {
    entityType: args.entityType,
    entityId: args.entityId,
    workerSlug: args.workerSlug,
    workflowKey: args.workflowKey,
    eventType: "agent_escalation_created",
    summary: `Escalation ${String(escalationId)} created for ${args.entityType}:${args.entityId}`,
    sourceRefsJson: JSON.stringify({
      escalationId: String(escalationId),
      sourceAlertRef: args.sourceAlertRef ?? null,
    }),
    occurredAt: now,
    createdAt: now,
  });

  return escalationId;
}

export async function closeAgentEscalation(
  ctx: MutationCtx,
  args: {
    escalationId?: Id<"agentEscalations">;
    actorClerkUserId: string;
    resolutionNote: string;
    closedAt?: number;
  },
) {
  if (!args.escalationId) return;
  const escalation = await ctx.db.get(args.escalationId);
  if (!escalation) return;
  if (
    escalation.status !== "open" &&
    escalation.status !== "in_review" &&
    escalation.status !== "escalated"
  ) {
    return;
  }

  const now = args.closedAt ?? Date.now();
  await ctx.db.patch(escalation._id, {
    status: "closed",
    resolvedByClerkUserId: args.actorClerkUserId,
    resolvedAt: now,
    resolutionNote: args.resolutionNote.slice(0, 2000),
    updatedAt: now,
  });

  await ctx.db.insert("auditEvents", {
    actorId: args.actorClerkUserId,
    action: "agent_escalation.closed_by_source",
    resourceType: "agentEscalation",
    resourceId: String(escalation._id),
    metadata: JSON.stringify({
      sourceAlertRef: escalation.sourceAlertRef ?? null,
      workflowKey: escalation.workflowKey,
    }).slice(0, 5000),
    createdAt: now,
  });
}
