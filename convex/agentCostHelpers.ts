import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export type AgentActionOutcome = "ok" | "error" | "escalated" | "skipped";
export type AgentCostOutcome =
  | "success"
  | "failed"
  | "escalated"
  | "human_review"
  | "avoided";

export function agentCostOutcomeFromAction(
  outcome: AgentActionOutcome,
  hasHumanReview = false,
): AgentCostOutcome {
  if (hasHumanReview) return "human_review";
  if (outcome === "ok") return "success";
  if (outcome === "error") return "failed";
  if (outcome === "escalated") return "escalated";
  return "avoided";
}

export function inferAgentCostVendor(model?: string) {
  const value = model?.toLowerCase() ?? "";
  if (!value) return undefined;
  if (value.includes("claude")) return "anthropic";
  if (value.includes("gpt") || value.includes("openai")) return "openai";
  if (value.includes("optum")) return "optum";
  if (value.includes("stedi")) return "stedi";
  if (value.includes("availity")) return "availity";
  if (value.includes("sandbox") || value.includes("mock")) return "mock";
  return "unknown";
}

export async function insertAgentCost(
  ctx: MutationCtx,
  args: {
    workerSlug: string;
    workflowKey: string;
    entityType?: string;
    entityId?: string;
    model?: string;
    vendor?: string;
    actionId?: Id<"agentActions">;
    costCents: number;
    latencyMs?: number;
    inputUnits?: number;
    outputUnits?: number;
    outcome: AgentCostOutcome;
    createdAt?: number;
  },
) {
  return await ctx.db.insert("agentCost", {
    workerSlug: args.workerSlug.slice(0, 80),
    workflowKey: args.workflowKey.slice(0, 160),
    entityType: args.entityType?.slice(0, 80),
    entityId: args.entityId?.slice(0, 240),
    model: args.model?.slice(0, 120),
    vendor: (args.vendor ?? inferAgentCostVendor(args.model))?.slice(0, 80),
    actionId: args.actionId,
    costCents: Math.max(0, Math.ceil(args.costCents)),
    latencyMs: args.latencyMs,
    inputUnits: args.inputUnits,
    outputUnits: args.outputUnits,
    outcome: args.outcome,
    createdAt: args.createdAt ?? Date.now(),
  });
}
