import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { resolveContextForActor } from "./patientAccess";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type EscalationStatus =
  | "open"
  | "in_review"
  | "approved"
  | "edited"
  | "rejected"
  | "escalated"
  | "closed";

const riskClass = v.union(
  v.literal("clinical"),
  v.literal("identity"),
  v.literal("billing"),
  v.literal("coverage"),
  v.literal("legal"),
  v.literal("technical"),
  v.literal("compliance"),
);

const urgency = v.union(
  v.literal("routine"),
  v.literal("same_day"),
  v.literal("urgent"),
);

const escalationStatus = v.union(
  v.literal("open"),
  v.literal("in_review"),
  v.literal("approved"),
  v.literal("edited"),
  v.literal("rejected"),
  v.literal("escalated"),
  v.literal("closed"),
);

const resolutionDecision = v.union(
  v.literal("approved"),
  v.literal("edited"),
  v.literal("rejected"),
  v.literal("escalated"),
  v.literal("closed"),
);

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

async function requireSupervisorOrAdmin(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const actor = await requireStaff(ctx, clerkUserId);
  if (actor.role !== "supervisor" && actor.role !== "admin") {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

function cleanLimit(limit?: number) {
  return Math.max(1, Math.min(200, Math.floor(limit ?? 50)));
}

function urgencyRank(value: "routine" | "same_day" | "urgent") {
  if (value === "urgent") return 0;
  if (value === "same_day") return 1;
  return 2;
}

export const create = internalMutation({
  args: {
    workerSlug: v.string(),
    workflowKey: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    riskClass,
    urgency,
    summary: v.string(),
    evidenceJson: v.string(),
    recommendedAction: v.string(),
    assignedRole: v.string(),
    assignedClerkUserId: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    sourceAlertRef: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"agentEscalations">> => {
    const now = Date.now();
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

    await ctx.db.insert("agentActions", {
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
  },
});

export const listForRole = query({
  args: {
    actorClerkUserId: v.string(),
    role: v.string(),
    status: v.optional(escalationStatus),
    urgency: v.optional(urgency),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const statuses: EscalationStatus[] = args.status
      ? [args.status]
      : ["open", "in_review"];
    const rows = (
      await Promise.all(
        statuses.map((status) =>
          ctx.db
            .query("agentEscalations")
            .withIndex("by_role_status", (q) =>
              q.eq("assignedRole", args.role).eq("status", status),
            )
            .collect(),
        ),
      )
    ).flat();

    return rows
      .filter((row) => !args.urgency || row.urgency === args.urgency)
      .sort((a, b) => {
        const urgencyDelta = urgencyRank(a.urgency) - urgencyRank(b.urgency);
        if (urgencyDelta !== 0) return urgencyDelta;
        const dueDelta = (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER);
        if (dueDelta !== 0) return dueDelta;
        return a.createdAt - b.createdAt;
      })
      .slice(0, cleanLimit(args.limit));
  },
});

export const listMine = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(escalationStatus),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db
      .query("agentEscalations")
      .withIndex("by_assigned_status", (q) =>
        q.eq("assignedClerkUserId", args.actorClerkUserId),
      )
      .collect();
    return rows
      .filter((row) => !args.status || row.status === args.status)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, cleanLimit(args.limit));
  },
});

export const unreadCount = query({
  args: {
    actorClerkUserId: v.string(),
    role: v.string(),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const mine = await ctx.db
      .query("agentEscalations")
      .withIndex("by_assigned_status", (q) =>
        q.eq("assignedClerkUserId", args.actorClerkUserId).eq("status", "open"),
      )
      .collect();
    const roleRows = await ctx.db
      .query("agentEscalations")
      .withIndex("by_role_status", (q) =>
        q.eq("assignedRole", args.role).eq("status", "open"),
      )
      .collect();

    const ids = new Set([
      ...mine.map((row) => String(row._id)),
      ...roleRows.map((row) => String(row._id)),
    ]);
    return ids.size;
  },
});

export const getDetail = query({
  args: {
    actorClerkUserId: v.string(),
    id: v.id("agentEscalations"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const row = await ctx.db.get(args.id);
    if (!row) return null;

    let patientSummary: null | {
      patientId: string;
      displayName: string | null;
      redacted: boolean;
    } = null;
    if (row.entityType === "patient") {
      const patientId = row.entityId as Id<"patients">;
      const access = await resolveContextForActor(
        ctx,
        args.actorClerkUserId,
        patientId,
      );
      if (access.allowed && access.patientId === patientId && access.patient) {
        patientSummary = {
          patientId: row.entityId,
          displayName: access.patient.displayName ?? null,
          redacted: false,
        };
      } else {
        patientSummary = {
          patientId: row.entityId,
          displayName: null,
          redacted: true,
        };
      }
    }

    return {
      ...row,
      evidence: safeParseJson(row.evidenceJson),
      patientSummary,
    };
  },
});

export const assign = mutation({
  args: {
    actorClerkUserId: v.string(),
    id: v.id("agentEscalations"),
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    await requireSupervisorOrAdmin(ctx, args.actorClerkUserId);
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError("Escalation not found.");
    const now = Date.now();
    await ctx.db.patch(args.id, {
      assignedClerkUserId: args.clerkUserId,
      updatedAt: now,
    });
    await audit(ctx, args.actorClerkUserId, args.id, "agent_escalation.assigned", {
      assignedClerkUserId: args.clerkUserId,
    });
    return await ctx.db.get(args.id);
  },
});

export const startReview = mutation({
  args: {
    actorClerkUserId: v.string(),
    id: v.id("agentEscalations"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError("Escalation not found.");
    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: "in_review",
      assignedClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    return await ctx.db.get(args.id);
  },
});

export const resolve = mutation({
  args: {
    actorClerkUserId: v.string(),
    id: v.id("agentEscalations"),
    decision: resolutionDecision,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError("Escalation not found.");
    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: args.decision,
      resolvedByClerkUserId: args.actorClerkUserId,
      resolutionNote: args.note?.trim().slice(0, 2000),
      resolvedAt: now,
      updatedAt: now,
    });
    await audit(ctx, args.actorClerkUserId, args.id, "agent_escalation.resolved", {
      decision: args.decision,
      hasNote: Boolean(args.note?.trim()),
    });
    return await ctx.db.get(args.id);
  },
});

async function audit(
  ctx: MutationCtx,
  actorId: string,
  escalationId: Id<"agentEscalations">,
  action: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "agentEscalation",
    resourceId: String(escalationId),
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function safeParseJson(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
