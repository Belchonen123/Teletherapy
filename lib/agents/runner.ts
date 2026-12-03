import { instrumentedMessage } from "../anthropic";
import { getRegisteredTool } from "./tool-registry";
import type {
  AgentRiskClass,
  AgentUrgency,
  CreateEscalationInput,
  ModelCallArgs,
  Runner,
  RunnerContext,
  ToolDefinition,
} from "./types";

const DEFAULT_ENTITY_TYPE = "agentWorkflow";
const DEFAULT_ENTITY_ID = "unscoped";

export function createRunner(ctx: RunnerContext): Runner {
  async function resolveTool(slug: string) {
    return (
      (await ctx.getToolDefinition?.(slug)) ??
      (getRegisteredTool(slug) as ToolDefinition<unknown, unknown> | undefined)
    );
  }

  async function escalate(
    args: Omit<CreateEscalationInput, "workerSlug" | "workflowKey">,
  ) {
    const escalationId = await ctx.createEscalation({
      ...args,
      workerSlug: ctx.workerConfig.slug,
      workflowKey: ctx.workflowKey,
    });

    await ctx.logAction({
      workerSlug: ctx.workerConfig.slug,
      workflowKey: ctx.workflowKey,
      actionType: "escalation",
      outcome: "escalated",
      escalationId,
      entityType: args.entityType,
      entityId: args.entityId,
      outputSummary: args.summary,
    });

    return escalationId;
  }

  return {
    callModel: async (args: ModelCallArgs) => {
      if (ctx.workerConfig.status === "inactive") {
        const actionId = await ctx.logAction({
          workerSlug: ctx.workerConfig.slug,
          workflowKey: ctx.workflowKey,
          actionType: "model_call",
          promptKey: args.promptKey,
          promptVersion: args.promptVersion,
          model: args.model ?? ctx.workerConfig.activeModel,
          outcome: "skipped",
          errorMessage: "worker inactive",
          entityType: ctx.entityType,
          entityId: ctx.entityId,
        });

        return {
          text: "",
          raw: null,
          usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
          costCents: 0,
          latencyMs: 0,
          actionId,
        };
      }

      if (
        ctx.workerConfig.activePromptVersionKey &&
        args.promptKey !== ctx.workerConfig.activePromptVersionKey
      ) {
        throw new Error("prompt not active for this worker");
      }

      const model = args.model ?? ctx.workerConfig.activeModel;
      if (!model) throw new Error("worker has no active model");

      return await instrumentedMessage({
        ...args,
        workerSlug: ctx.workerConfig.slug,
        workflowKey: ctx.workflowKey,
        model,
        entityType: ctx.entityType,
        entityId: ctx.entityId,
        logAction: ctx.logAction,
      });
    },

    callTool: async <I, O>(toolSlug: string, input: I) => {
      if (!ctx.workerConfig.allowedToolSlugs.includes(toolSlug)) {
        throw new Error("not permitted for this worker");
      }

      const tool = await resolveTool(toolSlug);
      if (!tool) throw new Error(`unknown tool: ${toolSlug}`);
      if (!tool.enabled) throw new Error(`tool disabled: ${toolSlug}`);

      const parsedInput = tool.inputSchema.parse(input);
      const inputHash = await hashReference(parsedInput);

      if (tool.requiresApproval) {
        const escalationId = await createToolEscalation(ctx, tool, inputHash);
        await ctx.logAction({
          workerSlug: ctx.workerConfig.slug,
          workflowKey: ctx.workflowKey,
          actionType: "tool_call",
          toolSlug,
          outcome: "escalated",
          escalationId,
          entityType: ctx.entityType,
          entityId: ctx.entityId,
          inputHash,
          outputSummary: `${toolSlug} requires human approval`,
        });

        return { ok: false, escalationId };
      }

      try {
        const startedAt =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        const output = await tool.invoke(
          {
            workerSlug: ctx.workerConfig.slug,
            callerClerkUserId: ctx.callerClerkUserId,
            entityType: ctx.entityType,
            entityId: ctx.entityId,
            workflowKey: ctx.workflowKey,
          },
          parsedInput,
        );
        const parsedOutput = tool.outputSchema.parse(output);
        const outputHash = await hashReference(parsedOutput);

        await ctx.logAction({
          workerSlug: ctx.workerConfig.slug,
          workflowKey: ctx.workflowKey,
          actionType: "tool_call",
          toolSlug,
          latencyMs: elapsedMs(startedAt),
          outcome: "ok",
          entityType: ctx.entityType,
          entityId: ctx.entityId,
          inputHash,
          outputHash,
          outputSummary: `${toolSlug} completed`,
        });

        return { ok: true, output: parsedOutput as O };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : `${toolSlug} failed`;
        await ctx.logAction({
          workerSlug: ctx.workerConfig.slug,
          workflowKey: ctx.workflowKey,
          actionType: "tool_call",
          toolSlug,
          outcome: "error",
          errorMessage: message,
          entityType: ctx.entityType,
          entityId: ctx.entityId,
          inputHash,
        });
        throw err;
      }
    },

    escalate,

    enforceCostCeiling: async () => {
      const ceiling = ctx.workerConfig.costCeilingCentsDaily;
      if (!ceiling || !ctx.getDailyCostCents) return false;

      const totalCents = await ctx.getDailyCostCents(ctx.workerConfig.slug);
      if (totalCents < ceiling) return false;

      await escalate({
        entityType: ctx.entityType ?? DEFAULT_ENTITY_TYPE,
        entityId: ctx.entityId ?? DEFAULT_ENTITY_ID,
        riskClass: "technical",
        urgency: "same_day",
        summary: `${ctx.workerConfig.displayName} exceeded daily cost ceiling`,
        evidenceJson: JSON.stringify({ totalCents, ceiling }),
        recommendedAction: "Review worker usage and lower autonomy if needed.",
        assignedRole: "admin",
      });

      return true;
    },
  };
}

async function createToolEscalation(
  ctx: RunnerContext,
  tool: ToolDefinition<unknown, unknown>,
  inputHash: string,
) {
  return await ctx.createEscalation({
    workerSlug: ctx.workerConfig.slug,
    workflowKey: ctx.workflowKey,
    entityType: ctx.entityType ?? DEFAULT_ENTITY_TYPE,
    entityId: ctx.entityId ?? DEFAULT_ENTITY_ID,
    riskClass: tool.riskClass,
    urgency: urgencyForRisk(tool.riskClass),
    summary: `${ctx.workerConfig.displayName} requested ${tool.slug}`,
    evidenceJson: JSON.stringify({ inputHash, toolSlug: tool.slug }),
    recommendedAction: "Review and approve or reject the requested tool call.",
    assignedRole: "supervisor",
  });
}

function urgencyForRisk(riskClass: AgentRiskClass): AgentUrgency {
  return riskClass === "clinical" || riskClass === "legal"
    ? "urgent"
    : "same_day";
}

function elapsedMs(startedAt: number) {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return Math.max(0, Math.round(now - startedAt));
}

async function hashReference(value: unknown) {
  const json = stableStringify(value);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = new TextEncoder().encode(json);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  let hash = 0;
  for (let i = 0; i < json.length; i += 1) {
    hash = (hash * 31 + json.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
