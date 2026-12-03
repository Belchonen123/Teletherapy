import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type GateStatus = "pass" | "warn" | "fail";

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

function hasEnv(name: string) {
  const value = process.env[name];
  return Boolean(value && !value.includes("<") && value.trim().length > 0);
}

function startOfUtcDay(ms: number) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function gate(args: {
  key: string;
  title: string;
  status: GateStatus;
  detail: string;
  blockers?: string[];
}) {
  return {
    key: args.key,
    title: args.title,
    status: args.status,
    detail: args.detail,
    blockers: args.blockers ?? [],
  };
}

export const getLaunchReadiness = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const now = Date.now();
    const todayStartMs = startOfUtcDay(now);
    const [workers, tools, prompts, actions, escalations, proceduralMemory] =
      await Promise.all([
        ctx.db.query("agentWorkers").collect(),
        ctx.db.query("agentTools").collect(),
        ctx.db.query("agentPrompts").collect(),
        ctx.db.query("agentActions").collect(),
        ctx.db.query("agentEscalations").collect(),
        ctx.db.query("memoryProcedural").collect(),
      ]);

    const activeWorkers = workers.filter((worker) => worker.status !== "inactive");
    const toolBySlug = new Map(tools.map((tool) => [tool.slug, tool]));
    const promptByKey = new Map(prompts.map((prompt) => [prompt.key, prompt]));
    const todayCostByWorker = new Map<string, number>();

    for (const action of actions) {
      if (action.createdAt < todayStartMs) continue;
      todayCostByWorker.set(
        action.workerSlug,
        (todayCostByWorker.get(action.workerSlug) ?? 0) + action.costCents,
      );
    }

    const promptBlockers: string[] = [];
    const toolBlockers: string[] = [];
    const costBlockers: string[] = [];

    for (const worker of activeWorkers) {
      if (!worker.activePromptVersionKey) {
        promptBlockers.push(`${worker.slug}: missing active prompt key`);
      } else {
        const prompt = promptByKey.get(worker.activePromptVersionKey);
        if (!prompt || prompt.status !== "active") {
          promptBlockers.push(`${worker.slug}: prompt is not active`);
        }
      }

      for (const slug of worker.allowedToolSlugs) {
        const tool = toolBySlug.get(slug);
        if (!tool || tool.status !== "active") {
          toolBlockers.push(`${worker.slug}: tool ${slug} unavailable`);
        }
      }

      if (typeof worker.costCeilingCentsDaily !== "number") {
        costBlockers.push(`${worker.slug}: missing daily cost ceiling`);
      } else if (
        (todayCostByWorker.get(worker.slug) ?? 0) > worker.costCeilingCentsDaily
      ) {
        costBlockers.push(`${worker.slug}: daily cost ceiling exceeded`);
      }
    }

    const openEscalations = escalations.filter((row) =>
      ["open", "in_review", "escalated"].includes(row.status),
    );
    const urgentEscalations = openEscalations.filter(
      (row) => row.urgency === "urgent" || row.urgency === "same_day",
    );
    const autopilotWorkers = workers.filter(
      (worker) => worker.status === "autopilot_sampling",
    );
    const baaConfirmed =
      (process.env.ANTHROPIC_BAA_CONFIRMED ?? "false").toLowerCase() === "true";

    const gates = [
      gate({
        key: "human_review",
        title: "Human review queue",
        status: urgentEscalations.length > 0 ? "fail" : openEscalations.length > 0 ? "warn" : "pass",
        detail: `${openEscalations.length} open escalations; ${urgentEscalations.length} urgent or same-day.`,
        blockers: urgentEscalations.map(
          (row) => `${row.workerSlug}: ${row.summary.slice(0, 120)}`,
        ),
      }),
      gate({
        key: "prompt_control",
        title: "Prompt control",
        status: promptBlockers.length ? "fail" : "pass",
        detail: `${activeWorkers.length} non-inactive workers checked for active prompt versions.`,
        blockers: promptBlockers,
      }),
      gate({
        key: "tool_control",
        title: "Tool control",
        status: toolBlockers.length ? "fail" : "pass",
        detail: `${tools.length} registered tools checked against active worker allowlists.`,
        blockers: toolBlockers,
      }),
      gate({
        key: "cost_ceiling",
        title: "Cost ceilings",
        status: costBlockers.length ? "fail" : "pass",
        detail: `${activeWorkers.length} active workers checked against daily ceiling configuration.`,
        blockers: costBlockers,
      }),
      gate({
        key: "phi_ai_vendor",
        title: "PHI AI vendor",
        status: hasEnv("ANTHROPIC_API_KEY") && baaConfirmed ? "pass" : "fail",
        detail: baaConfirmed
          ? "Anthropic API key present and BAA confirmation flag set."
          : "PHI-capable workers must stay non-autonomous until ANTHROPIC_BAA_CONFIRMED=true and API key are configured.",
      }),
      gate({
        key: "runtime_vendors",
        title: "Runtime vendors",
        status:
          hasEnv("DAILY_API_KEY") &&
          (hasEnv("CLERK_SECRET_KEY") || hasEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"))
            ? "pass"
            : "warn",
        detail:
          "Daily and Clerk are required for video/session launch; Retell, Resend, and Twilio may remain sandboxed per worker.",
      }),
      gate({
        key: "autopilot_sampling",
        title: "Autopilot sampling",
        status:
          autopilotWorkers.length > 0 &&
          (urgentEscalations.length > 0 || promptBlockers.length || toolBlockers.length)
            ? "fail"
            : autopilotWorkers.length > 0
              ? "warn"
              : "pass",
        detail: `${autopilotWorkers.length} workers currently in autopilot sampling.`,
        blockers:
          autopilotWorkers.length > 0 && urgentEscalations.length > 0
            ? ["Urgent/same-day escalations must be closed before autopilot sampling."]
            : [],
      }),
      gate({
        key: "procedural_memory",
        title: "Procedural memory",
        status: proceduralMemory.some((row) => row.status === "active")
          ? "pass"
          : "warn",
        detail: `${proceduralMemory.filter((row) => row.status === "active").length} active procedural memory rows available.`,
      }),
    ];

    const failedCount = gates.filter((row) => row.status === "fail").length;
    const warningCount = gates.filter((row) => row.status === "warn").length;

    return {
      checkedAt: now,
      overallStatus:
        failedCount > 0 ? ("blocked" as const) : warningCount > 0 ? ("needs_review" as const) : ("ready" as const),
      failedCount,
      warningCount,
      activeWorkerCount: activeWorkers.length,
      autopilotWorkerCount: autopilotWorkers.length,
      gates,
    };
  },
});
