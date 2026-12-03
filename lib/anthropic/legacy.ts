import type { Id } from "../../convex/_generated/dataModel";
import { instrumentedMessage } from "./instrumented";
import { PHI_PREAMBLE } from "./preamble";

export type LegacyAnthropicLogAction = (input: {
  workerSlug: string;
  workflowKey: string;
  actionType: string;
  toolSlug?: string;
  promptKey?: string;
  promptVersion?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  latencyMs?: number;
  costCents?: number;
  confidence?: number;
  outcome: "ok" | "error" | "escalated" | "skipped";
  errorMessage?: string;
  entityType?: string;
  entityId?: string;
  inputHash?: string;
  outputHash?: string;
  outputSummary?: string;
  escalationId?: Id<"agentEscalations">;
  humanReviewClerkUserId?: string;
}) => Promise<Id<"agentActions"> | null>;

export async function legacyAnthropicText(args: {
  workerSlug: string;
  workflowKey: string;
  promptKey: string;
  promptVersion: string;
  model: string;
  systemPrompt?: string;
  userContent: string;
  maxTokens: number;
  temperature?: number;
  entityType?: string;
  entityId?: string;
  includePhiPreamble?: boolean;
  logAction: LegacyAnthropicLogAction;
}) {
  const systemPrompt = [
    args.includePhiPreamble === false ? "" : PHI_PREAMBLE,
    args.systemPrompt ?? "Follow the user instructions exactly.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await instrumentedMessage({
    workerSlug: args.workerSlug,
    workflowKey: args.workflowKey,
    promptKey: args.promptKey,
    promptVersion: args.promptVersion,
    model: args.model,
    systemPrompt,
    userContent: args.userContent,
    maxTokens: args.maxTokens,
    temperature: args.temperature,
    entityType: args.entityType,
    entityId: args.entityId,
    logAction: args.logAction,
  });

  if (!result.text) {
    throw new Error("Anthropic response missing text.");
  }

  return result.text;
}
