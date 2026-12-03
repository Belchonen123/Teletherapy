import type { ZodType } from "zod";
import type { Id } from "../../convex/_generated/dataModel";
import type { InstrumentedMessageArgs } from "../anthropic";

export type WorkerStatus =
  | "inactive"
  | "shadow"
  | "draft"
  | "assist"
  | "approval"
  | "autopilot_sampling";

export type ToolSideEffectType =
  | "none"
  | "notify"
  | "write"
  | "external_call"
  | "financial"
  | "clinical";

export type AgentRiskClass =
  | "clinical"
  | "identity"
  | "billing"
  | "coverage"
  | "legal"
  | "technical"
  | "compliance";

export type AgentToolImplementationStatus =
  | "implemented"
  | "scaffold"
  | "stub"
  | "disabled"
  | "requires_convex_mutation";

export type AgentUrgency = "routine" | "same_day" | "urgent";

export type AgentActionOutcome = "ok" | "error" | "escalated" | "skipped";

export type AgentActionLogInput = {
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
  outcome: AgentActionOutcome;
  errorMessage?: string;
  entityType?: string;
  entityId?: string;
  inputHash?: string;
  outputHash?: string;
  outputSummary?: string;
  escalationId?: Id<"agentEscalations">;
  humanReviewClerkUserId?: string;
};

export type ToolInvocationContext = {
  workerSlug: string;
  callerClerkUserId: string;
  entityType?: string;
  entityId?: string;
  workflowKey: string;
};

export type ToolDefinition<I, O> = {
  slug: string;
  name: string;
  description: string;
  ownerWorker: string;
  implementationStatus: AgentToolImplementationStatus;
  inputSchema: ZodType<I>;
  outputSchema: ZodType<O>;
  sideEffectType: ToolSideEffectType;
  riskClass: AgentRiskClass;
  requiresApproval: boolean;
  enabled: boolean;
  invoke: (ctx: ToolInvocationContext, input: I) => Promise<O>;
};

export type WorkerConfig = {
  slug: string;
  displayName: string;
  role: string;
  status: WorkerStatus;
  allowedToolSlugs: string[];
  forbiddenActions: string[];
  ownerClerkUserId: string;
  costCeilingCentsDaily?: number;
  activePromptVersionKey?: string;
  activeModel?: string;
};

export type CreateEscalationInput = {
  workerSlug: string;
  workflowKey: string;
  entityType: string;
  entityId: string;
  riskClass: AgentRiskClass;
  urgency: AgentUrgency;
  summary: string;
  evidenceJson: string;
  recommendedAction: string;
  assignedRole: string;
  sourceAlertRef?: string;
};

export type SemanticFactInput = {
  entityType: string;
  entityId: string;
  factKey: string;
  factValue: string;
  confidence: number;
  source: string;
};

export type EpisodeInput = {
  entityType: string;
  entityId: string;
  workerSlug: string;
  workflowKey: string;
  eventType: string;
  summary: string;
  sourceRefsJson: string;
  occurredAt: number;
};

export type RunnerContext = {
  workerConfig: WorkerConfig;
  callerClerkUserId: string;
  workflowKey: string;
  entityType?: string;
  entityId?: string;
  logAction: (
    input: AgentActionLogInput,
  ) => Promise<Id<"agentActions"> | null>;
  createEscalation: (
    input: CreateEscalationInput,
  ) => Promise<Id<"agentEscalations">>;
  recordSemanticFact?: (input: SemanticFactInput) => Promise<void>;
  recordEpisode?: (input: EpisodeInput) => Promise<void>;
  getToolDefinition?: (
    slug: string,
  ) => Promise<ToolDefinition<unknown, unknown> | undefined>;
  getDailyCostCents?: (workerSlug: string) => Promise<number>;
};

export type ModelCallArgs = Omit<
  InstrumentedMessageArgs,
  "workerSlug" | "model" | "entityType" | "entityId" | "logAction"
> & {
  model?: string;
};

export type AgentModelResult = {
  text: string;
  raw: unknown;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
  };
  costCents: number;
  latencyMs: number;
  actionId: Id<"agentActions"> | null;
};

export type ToolCallResult<O> =
  | { ok: true; output: O }
  | { ok: false; escalationId: Id<"agentEscalations"> };

export type Runner = {
  callModel: (args: ModelCallArgs) => Promise<AgentModelResult>;
  callTool: <I, O>(
    toolSlug: string,
    input: I,
  ) => Promise<ToolCallResult<O>>;
  escalate: (
    args: Omit<CreateEscalationInput, "workerSlug" | "workflowKey">,
  ) => Promise<Id<"agentEscalations">>;
  enforceCostCeiling: () => Promise<boolean>;
};
