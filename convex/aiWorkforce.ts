import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type Outcome = "ok" | "error" | "escalated" | "skipped";
type CostOutcome = "success" | "failed" | "escalated" | "human_review" | "avoided";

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
}

function startOfUtcDay(ms: number) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function makeOutcomeCounts() {
  return { ok: 0, error: 0, escalated: 0, skipped: 0 };
}

function makeCostOutcomeCounts() {
  return { success: 0, failed: 0, escalated: 0, human_review: 0, avoided: 0 };
}

export const getLedger = query({
  args: {
    actorClerkUserId: v.string(),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const now = Date.now();
    const days = Math.max(1, Math.min(30, Math.floor(args.days ?? 7)));
    const sinceMs = startOfUtcDay(now) - (days - 1) * 24 * 60 * 60 * 1000;
    const todayStartMs = startOfUtcDay(now);

    const [workers, actions, costs, escalations] = await Promise.all([
      ctx.db.query("agentWorkers").collect(),
      ctx.db.query("agentActions").collect(),
      ctx.db.query("agentCost").collect(),
      ctx.db.query("agentEscalations").collect(),
    ]);

    const windowActions = actions.filter((action) => action.createdAt >= sinceMs);
    const windowCosts = costs.filter((cost) => cost.createdAt >= sinceMs);
    const workerRows = new Map<
      string,
      {
        workerSlug: string;
        displayName: string;
        status: string;
        actionCount: number;
        totalCostCents: number;
        todayCostCents: number;
        costCeilingCentsDaily?: number;
        outcomeCounts: Record<Outcome, number>;
        costOutcomeCounts: Record<CostOutcome, number>;
        modelCalls: number;
        toolCalls: number;
        lastActionAt?: number;
      }
    >();

    for (const worker of workers) {
      workerRows.set(worker.slug, {
        workerSlug: worker.slug,
        displayName: worker.displayName,
        status: worker.status,
        actionCount: 0,
        totalCostCents: 0,
        todayCostCents: 0,
        costCeilingCentsDaily: worker.costCeilingCentsDaily,
        outcomeCounts: makeOutcomeCounts(),
        costOutcomeCounts: makeCostOutcomeCounts(),
        modelCalls: 0,
        toolCalls: 0,
      });
    }

    const workflowRows = new Map<
      string,
      {
        workflowKey: string;
        actionCount: number;
        totalCostCents: number;
        outcomeCounts: Record<Outcome, number>;
        costOutcomeCounts: Record<CostOutcome, number>;
        lastActionAt?: number;
      }
    >();

    const costByOutcome = new Map<
      string,
      { outcome: string; count: number; totalCostCents: number }
    >();
    const costByVendorModel = new Map<
      string,
      {
        vendor: string;
        model: string;
        count: number;
        totalCostCents: number;
        totalLatencyMs: number;
        latencyCount: number;
      }
    >();

    for (const action of windowActions) {
      const workerRow =
        workerRows.get(action.workerSlug) ??
        {
          workerSlug: action.workerSlug,
          displayName: action.workerSlug,
          status: "unknown",
          actionCount: 0,
          totalCostCents: 0,
          todayCostCents: 0,
          outcomeCounts: makeOutcomeCounts(),
          costOutcomeCounts: makeCostOutcomeCounts(),
          modelCalls: 0,
          toolCalls: 0,
        };

      workerRow.actionCount += 1;
      workerRow.outcomeCounts[action.outcome as Outcome] += 1;
      if (action.actionType === "model_call") workerRow.modelCalls += 1;
      if (action.toolSlug) workerRow.toolCalls += 1;
      workerRow.lastActionAt = Math.max(workerRow.lastActionAt ?? 0, action.createdAt);
      workerRows.set(action.workerSlug, workerRow);

      const workflowRow =
        workflowRows.get(action.workflowKey) ??
        {
          workflowKey: action.workflowKey,
          actionCount: 0,
          totalCostCents: 0,
          outcomeCounts: makeOutcomeCounts(),
          costOutcomeCounts: makeCostOutcomeCounts(),
        };
      workflowRow.actionCount += 1;
      workflowRow.outcomeCounts[action.outcome as Outcome] += 1;
      workflowRow.lastActionAt = Math.max(
        workflowRow.lastActionAt ?? 0,
        action.createdAt,
      );
      workflowRows.set(action.workflowKey, workflowRow);
    }

    for (const cost of windowCosts) {
      const workerRow =
        workerRows.get(cost.workerSlug) ??
        {
          workerSlug: cost.workerSlug,
          displayName: cost.workerSlug,
          status: "unknown",
          actionCount: 0,
          totalCostCents: 0,
          todayCostCents: 0,
          outcomeCounts: makeOutcomeCounts(),
          costOutcomeCounts: makeCostOutcomeCounts(),
          modelCalls: 0,
          toolCalls: 0,
        };
      workerRow.totalCostCents += cost.costCents;
      if (cost.createdAt >= todayStartMs) workerRow.todayCostCents += cost.costCents;
      workerRow.costOutcomeCounts[cost.outcome as CostOutcome] += 1;
      workerRow.lastActionAt = Math.max(workerRow.lastActionAt ?? 0, cost.createdAt);
      workerRows.set(cost.workerSlug, workerRow);

      const workflowRow =
        workflowRows.get(cost.workflowKey) ??
        {
          workflowKey: cost.workflowKey,
          actionCount: 0,
          totalCostCents: 0,
          outcomeCounts: makeOutcomeCounts(),
          costOutcomeCounts: makeCostOutcomeCounts(),
        };
      workflowRow.totalCostCents += cost.costCents;
      workflowRow.costOutcomeCounts[cost.outcome as CostOutcome] += 1;
      workflowRow.lastActionAt = Math.max(
        workflowRow.lastActionAt ?? 0,
        cost.createdAt,
      );
      workflowRows.set(cost.workflowKey, workflowRow);

      const outcomeRow =
        costByOutcome.get(cost.outcome) ??
        { outcome: cost.outcome, count: 0, totalCostCents: 0 };
      outcomeRow.count += 1;
      outcomeRow.totalCostCents += cost.costCents;
      costByOutcome.set(cost.outcome, outcomeRow);

      const vendor = cost.vendor ?? "unknown";
      const model = cost.model ?? "unknown";
      const vendorModelKey = `${vendor}:${model}`;
      const vendorModelRow =
        costByVendorModel.get(vendorModelKey) ??
        {
          vendor,
          model,
          count: 0,
          totalCostCents: 0,
          totalLatencyMs: 0,
          latencyCount: 0,
        };
      vendorModelRow.count += 1;
      vendorModelRow.totalCostCents += cost.costCents;
      if (typeof cost.latencyMs === "number") {
        vendorModelRow.totalLatencyMs += cost.latencyMs;
        vendorModelRow.latencyCount += 1;
      }
      costByVendorModel.set(vendorModelKey, vendorModelRow);
    }

    const openEscalations = escalations.filter((row) =>
      ["open", "in_review", "escalated"].includes(row.status),
    );

    const escalationCountsByWorker = new Map<string, number>();
    for (const row of openEscalations) {
      escalationCountsByWorker.set(
        row.workerSlug,
        (escalationCountsByWorker.get(row.workerSlug) ?? 0) + 1,
      );
    }

    return {
      sinceMs,
      throughMs: now,
      totalCostCents: windowCosts.reduce((sum, row) => sum + row.costCents, 0),
      totalCostRowCount: windowCosts.length,
      totalActionCount: windowActions.length,
      openEscalationCount: openEscalations.length,
      urgentEscalationCount: openEscalations.filter(
        (row) => row.urgency === "urgent" || row.urgency === "same_day",
      ).length,
      workers: Array.from(workerRows.values())
        .map((row) => ({
          ...row,
          openEscalationCount: escalationCountsByWorker.get(row.workerSlug) ?? 0,
          costCeilingBreached:
            typeof row.costCeilingCentsDaily === "number" &&
            row.todayCostCents > row.costCeilingCentsDaily,
        }))
        .sort((a, b) => b.totalCostCents - a.totalCostCents),
      workflows: Array.from(workflowRows.values()).sort(
        (a, b) => b.totalCostCents - a.totalCostCents,
      ),
      costByOutcome: Array.from(costByOutcome.values()).sort(
        (a, b) => b.totalCostCents - a.totalCostCents || b.count - a.count,
      ),
      costByVendorModel: Array.from(costByVendorModel.values())
        .map((row) => ({
          vendor: row.vendor,
          model: row.model,
          count: row.count,
          totalCostCents: row.totalCostCents,
          avgLatencyMs:
            row.latencyCount > 0
              ? Math.round(row.totalLatencyMs / row.latencyCount)
              : null,
        }))
        .sort((a, b) => b.totalCostCents - a.totalCostCents || b.count - a.count),
      humanReviewCount: windowCosts.filter(
        (row) => row.outcome === "human_review" || row.outcome === "escalated",
      ).length,
      humanReviewMinutes: null as number | null,
    };
  },
});
