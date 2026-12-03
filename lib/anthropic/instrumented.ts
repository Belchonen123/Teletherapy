import type { Id } from "../../convex/_generated/dataModel";
import { estimateCostCents } from "./pricing";

export type ContentBlock =
  | { type: "text"; text: string }
  | Record<string, unknown>;

export type AgentActionLogInput = {
  workerSlug: string;
  workflowKey: string;
  actionType: "model_call";
  promptKey: string;
  promptVersion: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  latencyMs: number;
  costCents: number;
  outcome: "ok" | "error";
  errorMessage?: string;
  entityType?: string;
  entityId?: string;
};

export type InstrumentedMessageArgs = {
  workerSlug: string;
  workflowKey: string;
  promptKey: string;
  promptVersion: string;
  model: string;
  systemPrompt: string;
  userContent: string | ContentBlock[];
  maxTokens: number;
  temperature?: number;
  entityType?: string;
  entityId?: string;
  logAction: (
    input: AgentActionLogInput,
  ) => Promise<Id<"agentActions"> | null>;
};

type AnthropicMessageResponse = {
  content?: Array<{ type?: string; text?: string }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
};

export async function instrumentedMessage(args: InstrumentedMessageArgs) {
  const key = process.env.ANTHROPIC_API_KEY;
  const baaConfirmed = process.env.ANTHROPIC_BAA_CONFIRMED === "true";

  if (!key || !baaConfirmed) {
    return {
      text: "",
      raw: null,
      usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
      costCents: 0,
      latencyMs: 0,
      actionId: null,
    };
  }

  const startedAt =
    typeof performance !== "undefined" ? performance.now() : Date.now();

  try {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: args.model,
        max_tokens: args.maxTokens,
        temperature: args.temperature ?? 0,
        system: args.systemPrompt,
        messages: [
          {
            role: "user",
            content:
              typeof args.userContent === "string"
                ? [{ type: "text", text: args.userContent }]
                : args.userContent,
          },
        ],
      }),
    });

    const raw = (await resp.json()) as AnthropicMessageResponse;
    const latencyMs = elapsedMs(startedAt);

    if (!resp.ok) {
      const actionId = await args.logAction({
        workerSlug: args.workerSlug,
        workflowKey: args.workflowKey,
        actionType: "model_call",
        promptKey: args.promptKey,
        promptVersion: args.promptVersion,
        model: args.model,
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        latencyMs,
        costCents: 0,
        outcome: "error",
        errorMessage: `Anthropic request failed (${resp.status}).`,
        entityType: args.entityType,
        entityId: args.entityId,
      });

      return {
        text: "",
        raw,
        usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
        costCents: 0,
        latencyMs,
        actionId,
      };
    }

    const usage = {
      inputTokens: raw.usage?.input_tokens ?? 0,
      outputTokens: raw.usage?.output_tokens ?? 0,
      cachedInputTokens: raw.usage?.cache_read_input_tokens ?? 0,
    };
    const costCents = estimateCostCents({
      model: args.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cachedInputTokens: usage.cachedInputTokens,
    });
    const text = extractText(raw);
    const actionId = await args.logAction({
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      actionType: "model_call",
      promptKey: args.promptKey,
      promptVersion: args.promptVersion,
      model: args.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cachedInputTokens: usage.cachedInputTokens,
      latencyMs,
      costCents,
      outcome: "ok",
      entityType: args.entityType,
      entityId: args.entityId,
    });

    return { text, raw, usage, costCents, latencyMs, actionId };
  } catch (err) {
    const latencyMs = elapsedMs(startedAt);
    const message =
      err instanceof Error ? err.message : "Anthropic request failed.";
    const actionId = await args.logAction({
      workerSlug: args.workerSlug,
      workflowKey: args.workflowKey,
      actionType: "model_call",
      promptKey: args.promptKey,
      promptVersion: args.promptVersion,
      model: args.model,
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      latencyMs,
      costCents: 0,
      outcome: "error",
      errorMessage: message,
      entityType: args.entityType,
      entityId: args.entityId,
    });

    return {
      text: "",
      raw: { error: message },
      usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
      costCents: 0,
      latencyMs,
      actionId,
    };
  }
}

function elapsedMs(startedAt: number) {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return Math.max(0, Math.round(now - startedAt));
}

function extractText(raw: AnthropicMessageResponse) {
  return (
    raw.content
      ?.filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("")
      .trim() ?? ""
  );
}
