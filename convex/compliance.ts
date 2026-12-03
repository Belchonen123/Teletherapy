import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function requireStaff(ctx: QueryCtx, actorClerkUserId: string) {
  const actor = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", actorClerkUserId))
    .unique();

  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }

  return actor;
}

export const getControlsSummary = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    const [workers, tools, prompts, escalations, actions, auditEvents] =
      await Promise.all([
        ctx.db.query("agentWorkers").collect(),
        ctx.db.query("agentTools").collect(),
        ctx.db.query("agentPrompts").collect(),
        ctx.db.query("agentEscalations").collect(),
        ctx.db.query("agentActions").collect(),
        ctx.db.query("auditEvents").order("desc").take(20),
      ]);

    const openEscalations = escalations.filter((row) =>
      ["open", "in_review", "escalated"].includes(row.status),
    );

    return {
      actorRole: actor.role,
      workerCount: workers.length,
      activeWorkerCount: workers.filter((row) => row.status !== "inactive").length,
      toolCount: tools.length,
      approvalToolCount: tools.filter((row) => row.requiresApproval).length,
      activePromptCount: prompts.filter((row) => row.status === "active").length,
      openEscalationCount: openEscalations.length,
      loggedActionCount: actions.length,
      auditEvents: auditEvents.map((row) => ({
        _id: row._id,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        createdAt: row.createdAt,
      })),
    };
  },
});
