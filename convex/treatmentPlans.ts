import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistId(
  ctx: QueryCtx | MutationCtx,
  actor: Doc<"appUsers">,
): Promise<Id<"therapists"> | null> {
  if (!actor?.email) return null;
  const therapist = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
    .unique();
  return therapist?._id ?? null;
}

function requireStaffRole(actor: Doc<"appUsers"> | null) {
  const role = actor?.role;
  if (role !== "therapist" && role !== "supervisor" && role !== "admin") {
    throw new ConvexError("Forbidden");
  }
}

export const getActivePlanForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    requireStaffRole(actor);

    // TODO: enforce therapist-patient assignment in addition to role checks.
    const active = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", args.patientId).eq("status", "active"),
      )
      .order("desc")
      .first();
    if (!active) return null;

    const goals = await ctx.db
      .query("treatmentPlanGoals")
      .withIndex("by_plan", (q) => q.eq("planId", active._id))
      .order("asc")
      .collect();

    return { plan: active, goals };
  },
});

export const getLatestPlanForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    requireStaffRole(actor);

    const latest = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .first();

    if (!latest) return null;

    const goals = await ctx.db
      .query("treatmentPlanGoals")
      .withIndex("by_plan", (q) => q.eq("planId", latest._id))
      .order("asc")
      .collect();

    return { plan: latest, goals };
  },
});

export const getActivePlanForPatientPortal = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (actor.role !== "patient") throw new ConvexError("Forbidden");

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Forbidden");

    const active = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", args.patientId).eq("status", "active"),
      )
      .order("desc")
      .first();
    if (!active) return null;

    const goals = await ctx.db
      .query("treatmentPlanGoals")
      .withIndex("by_plan", (q) => q.eq("planId", active._id))
      .order("asc")
      .collect();

    return { plan: active, goals };
  },
});

export const createDraftPlan = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const therapistId = await resolveTherapistId(ctx, actor);
    if (!therapistId)
      throw new ConvexError("Therapist profile not found for this user.");

    const latest = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .first();
    const nextVersion = (latest?.version ?? 0) + 1;
    const now = Date.now();

    const planId = await ctx.db.insert("treatmentPlans", {
      patientId: args.patientId,
      therapistId,
      status: "draft",
      version: nextVersion,
      title: (args.title ?? "Treatment plan").trim() || "Treatment plan",
      summary: "",
      diagnoses: [],
      effectiveAt: undefined,
      nextReviewDueAt: now + 90 * 24 * 60 * 60 * 1000,
      lastReviewedAt: undefined,
      requiresPatientAcknowledgment: true,
      patientAcknowledgedAt: undefined,
      patientAcknowledgmentPdfStorageId: undefined,
      patientAcknowledgmentFileAssetId: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_created",
      resourceType: "treatmentPlan",
      resourceId: planId,
      metadata: JSON.stringify({
        patientId: args.patientId,
        version: nextVersion,
      }),
      createdAt: now,
    });

    return { planId };
  },
});

export const updatePlan = mutation({
  args: {
    actorClerkUserId: v.string(),
    planId: v.id("treatmentPlans"),
    title: v.optional(v.string()),
    summary: v.optional(v.string()),
    diagnoses: v.optional(v.array(v.string())),
    nextReviewDueAt: v.optional(v.number()),
    requiresPatientAcknowledgment: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new ConvexError("Plan not found.");
    if (plan.status !== "draft" && plan.status !== "active")
      throw new ConvexError("Plan is not editable.");

    const now = Date.now();
    await ctx.db.patch(args.planId, {
      title: args.title ?? plan.title,
      summary: args.summary ?? plan.summary,
      diagnoses: args.diagnoses ?? plan.diagnoses,
      nextReviewDueAt: args.nextReviewDueAt ?? plan.nextReviewDueAt,
      requiresPatientAcknowledgment:
        args.requiresPatientAcknowledgment ??
        plan.requiresPatientAcknowledgment,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_updated",
      resourceType: "treatmentPlan",
      resourceId: args.planId,
      metadata: JSON.stringify({}),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const addGoal = mutation({
  args: {
    actorClerkUserId: v.string(),
    planId: v.id("treatmentPlans"),
    title: v.string(),
    measure: v.optional(v.string()),
    baseline: v.optional(v.string()),
    target: v.optional(v.string()),
    targetDate: v.optional(v.number()),
    modalities: v.optional(v.array(v.string())),
    frequency: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new ConvexError("Plan not found.");
    if (plan.status !== "draft" && plan.status !== "active")
      throw new ConvexError("Plan is not editable.");

    const now = Date.now();
    const goalId = await ctx.db.insert("treatmentPlanGoals", {
      planId: args.planId,
      patientId: plan.patientId,
      title: args.title.trim().slice(0, 240),
      measure: args.measure?.trim().slice(0, 140),
      baseline: args.baseline?.trim().slice(0, 140),
      target: args.target?.trim().slice(0, 140),
      targetDate: args.targetDate,
      modalities: args.modalities ?? [],
      frequency: args.frequency?.trim().slice(0, 80),
      status: "in_progress",
      statusReason: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(args.planId, { updatedAt: now });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_goal_added",
      resourceType: "treatmentPlan",
      resourceId: args.planId,
      metadata: JSON.stringify({ goalId }),
      createdAt: now,
    });

    return { goalId };
  },
});

export const updateGoal = mutation({
  args: {
    actorClerkUserId: v.string(),
    goalId: v.id("treatmentPlanGoals"),
    title: v.optional(v.string()),
    measure: v.optional(v.string()),
    baseline: v.optional(v.string()),
    target: v.optional(v.string()),
    targetDate: v.optional(v.number()),
    modalities: v.optional(v.array(v.string())),
    frequency: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("in_progress"),
        v.literal("achieved"),
        v.literal("modified"),
        v.literal("discontinued"),
      ),
    ),
    statusReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const goal = await ctx.db.get(args.goalId);
    if (!goal) throw new ConvexError("Goal not found.");

    const plan = await ctx.db.get(goal.planId);
    if (!plan) throw new ConvexError("Plan not found.");
    if (plan.status !== "draft" && plan.status !== "active")
      throw new ConvexError("Plan is not editable.");

    const now = Date.now();
    await ctx.db.patch(args.goalId, {
      title: args.title ?? goal.title,
      measure: args.measure ?? goal.measure,
      baseline: args.baseline ?? goal.baseline,
      target: args.target ?? goal.target,
      targetDate: args.targetDate ?? goal.targetDate,
      modalities: args.modalities ?? goal.modalities,
      frequency: args.frequency ?? goal.frequency,
      status: args.status ?? goal.status,
      statusReason: args.statusReason ?? goal.statusReason,
      updatedAt: now,
    });

    await ctx.db.insert("treatmentGoalProgressEvents", {
      goalId: args.goalId,
      planId: goal.planId,
      patientId: goal.patientId,
      actorClerkUserId: args.actorClerkUserId,
      kind: "status_change",
      narrative: args.status ? `Status set to ${args.status}` : undefined,
      createdAt: now,
    });

    await ctx.db.patch(goal.planId, { updatedAt: now });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_goal_updated",
      resourceType: "treatmentGoal",
      resourceId: args.goalId,
      metadata: JSON.stringify({ planId: goal.planId }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const publishPlan = mutation({
  args: { actorClerkUserId: v.string(), planId: v.id("treatmentPlans") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new ConvexError("Plan not found.");
    if (plan.status !== "draft")
      throw new ConvexError("Only draft plans can be published.");

    // Supersede existing active plan.
    const existing = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", plan.patientId).eq("status", "active"),
      )
      .order("desc")
      .first();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: "superseded",
        updatedAt: now,
      });
    }

    await ctx.db.patch(args.planId, {
      status: "active",
      effectiveAt: now,
      updatedAt: now,
    });

    // Ensure a review task exists.
    if (plan.nextReviewDueAt) {
      await ctx.db.insert("treatmentPlanReviewTasks", {
        planId: args.planId,
        patientId: plan.patientId,
        therapistId: plan.therapistId,
        dueAt: plan.nextReviewDueAt,
        status: "pending",
        completedAt: undefined,
        createdAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_published",
      resourceType: "treatmentPlan",
      resourceId: args.planId,
      metadata: JSON.stringify({
        patientId: plan.patientId,
        version: plan.version,
      }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const recordPatientAcknowledgment = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    planId: v.id("treatmentPlans"),
    signedName: v.string(),
    ipAddress: v.string(),
    pdfStorageId: v.id("_storage"),
    fileAssetId: v.id("fileAssets"),
    signedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (actor.role !== "patient") throw new ConvexError("Forbidden");

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Forbidden");

    const plan = await ctx.db.get(args.planId);
    if (!plan || plan.patientId !== args.patientId)
      throw new ConvexError("Plan not found.");
    if (plan.status !== "active")
      throw new ConvexError("Only active plans can be acknowledged.");

    const now = Date.now();
    await ctx.db.patch(args.planId, {
      patientAcknowledgedAt: args.signedAt,
      patientAcknowledgmentPdfStorageId: args.pdfStorageId,
      patientAcknowledgmentFileAssetId: args.fileAssetId,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_acknowledged",
      resourceType: "treatmentPlan",
      resourceId: args.planId,
      metadata: JSON.stringify({ ipAddress: args.ipAddress }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const listReviewTasksForTherapist = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    requireStaffRole(actor);

    const therapistId = await resolveTherapistId(ctx, actor);
    if (!therapistId) return [];

    const now = Date.now();
    const horizon = now + 14 * 24 * 60 * 60 * 1000;

    const tasks = await ctx.db
      .query("treatmentPlanReviewTasks")
      .withIndex("by_therapist_status_due", (q) =>
        q.eq("therapistId", therapistId).eq("status", "pending"),
      )
      .filter((q) => q.lte(q.field("dueAt"), horizon))
      .collect();

    return tasks.sort((a, b) => a.dueAt - b.dueAt).slice(0, 50);
  },
});

export const getSuggestionContextForStaff = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    // TODO: enforce therapist-patient assignment in addition to role checks.
    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");

    const screenings = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(10);

    const intake = await ctx.db
      .query("intakeResponses")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .first();

    const diagnoses = await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient_active", (q) =>
        q.eq("patientId", args.patientId).eq("status", "active"),
      )
      .order("desc")
      .take(10);

    return {
      patient: {
        id: patient._id,
        clerkUserId: patient.clerkUserId,
        displayName: patient.displayName,
        stateOfResidence: patient.encryptedStateOfResidence
          ? "encrypted"
          : undefined,
      },
      screenings,
      intake: intake
        ? { symptoms: intake.symptoms, status: intake.status }
        : null,
      diagnoses: diagnoses.map((d) => ({
        icd10Code: d.icd10Code,
        icd10Title: d.icd10Title,
        axis: d.axis,
      })),
    };
  },
});

export const markReviewTaskDone = mutation({
  args: {
    actorClerkUserId: v.string(),
    taskId: v.id("treatmentPlanReviewTasks"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    requireStaffRole(actor);

    const task = await ctx.db.get(args.taskId);
    if (!task) throw new ConvexError("Task not found.");

    const now = Date.now();
    await ctx.db.patch(args.taskId, {
      status: "done",
      completedAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(task.planId, { lastReviewedAt: now, updatedAt: now });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_review_completed",
      resourceType: "treatmentPlanReviewTask",
      resourceId: args.taskId,
      metadata: JSON.stringify({ planId: task.planId }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const internalPingReviewTasks = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Minimal in-app nudge: write an audit event. We'll expand to real notifications later.
    const due = await ctx.db
      .query("treatmentPlanReviewTasks")
      .filter((q) => q.eq(q.field("status"), "pending"))
      .filter((q) => q.lte(q.field("dueAt"), Date.now()))
      .collect();

    const now = Date.now();
    for (const task of due.slice(0, 100)) {
      await ctx.db.insert("auditEvents", {
        actorId: "system",
        action: "treatment_plan_review_due",
        resourceType: "treatmentPlanReviewTask",
        resourceId: task._id,
        metadata: JSON.stringify({
          planId: task.planId,
          therapistId: task.therapistId,
        }),
        createdAt: now,
      });
    }

    return { ok: true, count: due.length };
  },
});
