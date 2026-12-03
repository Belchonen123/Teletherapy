import { ConvexError, v } from "convex/values";
import {
  action,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createRunner } from "../lib/agents/runner";
import {
  buildUserContent,
  parseOutput,
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  type MayaIntakeCallSummary,
} from "../lib/anthropic/maya/intake-call-summary";
import { PHI_PREAMBLE } from "../lib/anthropic";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type Risk = "green" | "yellow" | "red" | "unknown";
type InboundCallResult = {
  leadId: Id<"leads">;
  callSessionId: Id<"callSessions">;
  intakeLinkId?: Id<"intakeLinks">;
  riskClassification: Risk;
  escalationId?: Id<"agentEscalations">;
};

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

const parsedCall = v.object({
  callId: v.optional(v.string()),
  phone: v.string(),
  transcript: v.string(),
  summary: v.optional(v.string()),
  durationSeconds: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  endedAt: v.optional(v.number()),
});

export const handleInboundCall = action({
  args: { call: parsedCall },
  handler: async (ctx, args): Promise<InboundCallResult> => {
    const now = Date.now();
    const risk = classifyRisk(args.call.transcript);
    const worker =
      (await ctx.runQuery(internal.agentWorkers.getBySlug, {
        slug: "maya",
      })) ?? fallbackMayaWorker();

    const runner = createRunner({
      workerConfig: worker,
      workflowKey: "intake.call",
      callerClerkUserId: "system:maya",
      entityType: "call",
      entityId: args.call.callId ?? args.call.phone,
      logAction: async (input) =>
        await ctx.runMutation(internal.agentActions.logAction, input),
      createEscalation: async (input) =>
        await ctx.runMutation(internal.agentEscalations.create, input),
    });

    let structured: MayaIntakeCallSummary = heuristicSummary(args.call.transcript);
    const modelResult = await runner.callModel({
      workflowKey: "intake.call",
      promptKey: PROMPT_KEY,
      promptVersion: PROMPT_VERSION,
      model: PROMPT_MODEL,
      systemPrompt: `${PHI_PREAMBLE}\n\n${SYSTEM_PROMPT}`,
      userContent: buildUserContent({
        transcript: args.call.transcript,
        durationSeconds: args.call.durationSeconds,
      }),
      maxTokens: 600,
      temperature: 0.1,
    });
    if (modelResult.text) {
      try {
        structured = parseOutput(modelResult.text);
      } catch (err) {
        await ctx.runMutation(internal.agentActions.logAction, {
          workerSlug: "maya",
          workflowKey: "intake.call",
          actionType: "parse_error",
          promptKey: PROMPT_KEY,
          promptVersion: PROMPT_VERSION,
          model: PROMPT_MODEL,
          outcome: "error",
          errorMessage:
            err instanceof Error ? err.message : "Maya summary parse failed.",
          entityType: "call",
          entityId: args.call.callId ?? args.call.phone,
        });
      }
    }

    const persisted = await ctx.runMutation(
      internal.mayaInternal.persistInboundCall,
      {
      call: args.call,
      summaryText:
        args.call.summary ??
        structured.reasonForCare ??
        "Inbound call captured by Maya sandbox.",
      riskClassification:
        risk === "green" && structured.escalationRequired ? "yellow" : risk,
      riskSignals: structured.riskSignals,
      now,
      },
    );

    let escalationId: Id<"agentEscalations"> | undefined;
    const shouldEscalate =
      persisted.riskClassification === "red" ||
      persisted.riskClassification === "yellow" ||
      structured.escalationRequired;

    if (shouldEscalate) {
      escalationId = await ctx.runMutation(internal.agentEscalations.create, {
        workerSlug: "maya",
        workflowKey: "intake.call",
        entityType: "callSession",
        entityId: String(persisted.callSessionId),
        riskClass: "clinical",
        urgency: persisted.riskClassification === "red" ? "urgent" : "same_day",
        summary:
          persisted.riskClassification === "red"
            ? "Inbound call contains red risk language"
            : "Inbound call needs human review",
        evidenceJson: JSON.stringify({
          callSessionId: String(persisted.callSessionId),
          leadId: String(persisted.leadId),
          phone: args.call.phone,
          riskClassification: persisted.riskClassification,
          riskSignals: structured.riskSignals,
          retellCallId: args.call.callId ?? null,
        }),
        recommendedAction:
          persisted.riskClassification === "red"
            ? "Call the person back immediately using the clinic crisis protocol. Do not send intake-only messaging."
            : "Review caller identity and risk signals before normal intake follow-up.",
        assignedRole: "supervisor",
        dueAt:
          persisted.riskClassification === "red"
            ? now + 15 * 60 * 1000
            : now + 24 * 60 * 60 * 1000,
        sourceAlertRef: `callSessions:${String(persisted.callSessionId)}`,
      });
      await ctx.runMutation(internal.mayaInternal.linkEscalation, {
        callSessionId: persisted.callSessionId,
        escalationId,
      });
    }

    await ctx.runMutation(internal.agentActions.logAction, {
      workerSlug: "maya",
      workflowKey: "intake.call",
      actionType: "write",
      toolSlug: "create_lead_from_call",
      outcome: shouldEscalate ? "escalated" : "ok",
      entityType: "lead",
      entityId: String(persisted.leadId),
      escalationId,
      outputSummary: "Maya sandbox call processed.",
    });

    return { ...persisted, escalationId };
  },
});

export const listMayaCallSessions = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    return await ctx.db
      .query("callSessions")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
  },
});

export const listLeads = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    return await ctx.db
      .query("leads")
      .withIndex("by_status_updated", (q) => q.gte("status", "new"))
      .order("desc")
      .take(limit);
  },
});

export const getCallSessionDetail = query({
  args: {
    actorClerkUserId: v.string(),
    callSessionId: v.id("callSessions"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const callSession = await ctx.db.get(args.callSessionId);
    if (!callSession) return null;
    const lead = callSession.leadId ? await ctx.db.get(callSession.leadId) : null;
    const intakeLinks = callSession.leadId
      ? await ctx.db
          .query("intakeLinks")
          .withIndex("by_lead", (q) => q.eq("leadId", callSession.leadId))
          .order("desc")
          .take(5)
      : [];
    const events = callSession.leadId
      ? await ctx.db
          .query("communicationEvents")
          .withIndex("by_entity", (q) =>
            q.eq("entityType", "lead").eq("entityId", String(callSession.leadId)),
          )
          .order("desc")
          .take(10)
      : [];

    return { callSession, lead, intakeLinks, events };
  },
});

function classifyRisk(transcript: string): Risk {
  const text = transcript.toLowerCase();
  const red = [
    "suicide",
    "kill myself",
    "end my life",
    "hurt myself",
    "hurt someone",
    "homicide",
    "overdose",
  ];
  if (red.some((term) => text.includes(term))) return "red";
  const yellow = ["crisis", "unsafe", "panic", "can't cope", "self harm"];
  if (yellow.some((term) => text.includes(term))) return "yellow";
  return text.trim() ? "green" : "unknown";
}

function heuristicSummary(transcript: string) {
  return {
    reasonForCare:
      transcript.slice(0, 240) || "Caller requested teletherapy intake.",
    hasInsurance: /\binsurance|medicaid|aetna|blue cross|bcbs/i.test(transcript)
      ? true
      : null,
    insurancePayorGuess: null,
    isReturningPatient: /\breturning|again|existing patient/i.test(transcript),
    preferredCallback: null,
    riskSignals: classifyRisk(transcript) === "green" ? [] : ["risk language"],
    openQuestions: [],
    escalationRequired: classifyRisk(transcript) !== "green",
  };
}

function fallbackMayaWorker() {
  return {
    slug: "maya",
    displayName: "Maya",
    role: "front_door",
    status: "inactive" as const,
    allowedToolSlugs: [],
    forbiddenActions: [],
    ownerClerkUserId: "system",
    activeModel: PROMPT_MODEL,
  };
}
