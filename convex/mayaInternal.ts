import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

const parsedCall = v.object({
  callId: v.optional(v.string()),
  phone: v.string(),
  transcript: v.string(),
  summary: v.optional(v.string()),
  durationSeconds: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  endedAt: v.optional(v.number()),
});

export const persistInboundCall = internalMutation({
  args: {
    call: parsedCall,
    summaryText: v.string(),
    riskClassification: v.union(
      v.literal("green"),
      v.literal("yellow"),
      v.literal("red"),
      v.literal("unknown"),
    ),
    riskSignals: v.array(v.string()),
    now: v.number(),
  },
  handler: async (ctx, args) => {
    const existingLead = await ctx.db
      .query("leads")
      .withIndex("by_phone", (q) => q.eq("phone", args.call.phone))
      .order("desc")
      .first();

    const leadId =
      existingLead?._id ??
      (await ctx.db.insert("leads", {
        phone: args.call.phone,
        displayName: undefined,
        source: "call",
        status: "new",
        riskFlag: args.riskClassification,
        lastContactedAt: args.now,
        createdAt: args.now,
        updatedAt: args.now,
      }));

    if (existingLead) {
      await ctx.db.patch(existingLead._id, {
        riskFlag: args.riskClassification,
        lastContactedAt: args.now,
        updatedAt: args.now,
      });
    }

    const callSessionId = await ctx.db.insert("callSessions", {
      leadId,
      channel: "retell_inbound",
      phone: args.call.phone,
      startedAt: args.call.startedAt ?? args.now,
      endedAt: args.call.endedAt,
      summaryText: args.summaryText.slice(0, 1000),
      riskClassification: args.riskClassification,
      retellCallId: args.call.callId,
      createdAt: args.now,
    });

    let intakeLinkId;
    if (args.riskClassification === "green") {
      const intakeTokenHash = makeTokenHash(`${leadId}:${callSessionId}:${args.now}`);
      intakeLinkId = await ctx.db.insert("intakeLinks", {
        leadId,
        tokenHash: intakeTokenHash,
        sentVia: "sms",
        sentAt: args.now,
        opened: false,
        expiresAt: args.now + 14 * 24 * 60 * 60 * 1000,
      });
      await ctx.db.insert("communicationEvents", {
        entityType: "lead",
        entityId: String(leadId),
        channel: "sms",
        direction: "out",
        provider: "sandbox",
        status: "sandboxed",
        bodyPreview: "Sandbox intake link sent.",
        createdAt: args.now,
      });
      await ctx.db.patch(leadId, { status: "intake_sent", updatedAt: args.now });
      await ctx.db.insert("intakeSessions", {
        leadId,
        status: "started",
        currentStepKey: "maya_handoff",
        channelStarted: "voice",
        resumeTokenHash: makeTokenHash(`maya:${leadId}:${args.now}`),
        lastActivityAt: args.now,
        riskLevel: "green",
        createdAt: args.now,
      });
    } else {
      await ctx.db.insert("communicationEvents", {
        entityType: "lead",
        entityId: String(leadId),
        channel: "sms",
        direction: "out",
        provider: "sandbox",
        status: "sandboxed",
        bodyPreview: "Sandbox safety-review message held for staff review.",
        createdAt: args.now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: "system:maya",
      action: "maya.inbound_call_processed",
      resourceType: "callSession",
      resourceId: String(callSessionId),
      metadata: JSON.stringify({
        leadId: String(leadId),
        riskClassification: args.riskClassification,
        riskSignalCount: args.riskSignals.length,
        retellCallId: args.call.callId ?? null,
      }).slice(0, 5000),
      createdAt: args.now,
    });

    return {
      leadId,
      callSessionId,
      intakeLinkId,
      riskClassification: args.riskClassification,
    };
  },
});

export const linkEscalation = internalMutation({
  args: {
    callSessionId: v.id("callSessions"),
    escalationId: v.id("agentEscalations"),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.callSessionId, { escalationId: args.escalationId });
  },
});

function makeTokenHash(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
