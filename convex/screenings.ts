import { v } from "convex/values";

import { mutation, query, type MutationCtx } from "./_generated/server";

const phq9Severity = v.union(
  v.literal("minimal"),
  v.literal("mild"),
  v.literal("moderate"),
  v.literal("moderately_severe"),
  v.literal("severe"),
);

const screeningType = v.union(v.literal("phq9"), v.literal("gad7"));

const screeningResponse = v.object({
  questionId: v.string(),
  score: v.number(),
});

async function ensurePatient(ctx: MutationCtx, clerkUserId: string) {
  const existing = await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  if (existing) {
    return existing;
  }

  const now = Date.now();
  const patientId = await ctx.db.insert("patients", {
    clerkUserId,
    displayName: "Encrypted patient intake",
    status: "intake",
    createdAt: now,
    updatedAt: now,
  });

  return await ctx.db.get(patientId);
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const latestPhq9 = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("screenings")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .order("desc")
      .first();
  },
});

export const latestGad7 = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .unique();

    if (!patient) {
      return null;
    }

    return await ctx.db
      .query("screenings")
      .withIndex("by_patient_type", (q) =>
        q.eq("patientId", patient._id).eq("screeningType", "gad7"),
      )
      .order("desc")
      .first();
  },
});

export const listMine = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("screenings")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .order("desc")
      .take(50);
  },
});

export const recordPhq9 = mutation({
  args: {
    clerkUserId: v.string(),
    responses: v.array(screeningResponse),
    totalScore: v.number(),
    severity: phq9Severity,
    interpretation: v.string(),
    q9Score: v.number(),
    highRisk: v.boolean(),
  },
  handler: async (ctx, args) => {
    const patient = await ensurePatient(ctx, args.clerkUserId);

    if (!patient) {
      throw new Error("Unable to create patient record.");
    }

    const now = Date.now();
    const screeningId = await ctx.db.insert("screenings", {
      clerkUserId: args.clerkUserId,
      patientId: patient._id,
      screeningType: "phq9",
      responses: args.responses,
      totalScore: args.totalScore,
      severity: args.severity,
      interpretation: args.interpretation,
      q9Score: args.q9Score,
      highRisk: args.highRisk,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.clerkUserId,
      "screening.phq9.completed",
      "screening",
      screeningId,
      {
        totalScore: args.totalScore,
        severity: args.severity,
        highRisk: args.highRisk,
        q9Score: args.q9Score,
      },
    );

    let alertId;

    if (args.highRisk) {
      alertId = await ctx.db.insert("clinicalAlerts", {
        clerkUserId: args.clerkUserId,
        patientId: patient._id,
        screeningId,
        alertType: "phq9_q9_positive",
        severity: args.q9Score >= 3 ? "urgent" : "high",
        status: "open",
        message:
          "PHQ-9 item 9 was answered above zero. Clinical team review is needed.",
        q9Score: args.q9Score,
        totalScore: args.totalScore,
        triggeredAt: now,
        createdAt: now,
        updatedAt: now,
      });

      await audit(
        ctx,
        args.clerkUserId,
        "clinical_alert.phq9_q9_positive.created",
        "clinicalAlert",
        alertId,
        {
          screeningId,
          q9Score: args.q9Score,
          totalScore: args.totalScore,
        },
      );
    }

    return { screeningId, alertId };
  },
});

export const recordGad7 = mutation({
  args: {
    clerkUserId: v.string(),
    responses: v.array(screeningResponse),
    totalScore: v.number(),
    severity: v.union(
      v.literal("minimal"),
      v.literal("mild"),
      v.literal("moderate"),
      v.literal("severe"),
    ),
    interpretation: v.string(),
    durationMs: v.optional(v.number()),
    assignmentId: v.optional(v.id("screeningAssignments")),
  },
  handler: async (ctx, args) => {
    const patient = await ensurePatient(ctx, args.clerkUserId);

    if (!patient) {
      throw new Error("Unable to create patient record.");
    }

    const now = Date.now();
    const screeningId = await ctx.db.insert("screenings", {
      clerkUserId: args.clerkUserId,
      patientId: patient._id,
      screeningType: "gad7",
      responses: args.responses,
      totalScore: args.totalScore,
      severity: args.severity,
      interpretation: args.interpretation,
      q9Score: 0,
      highRisk: args.totalScore >= 15,
      durationMs: args.durationMs,
      assignmentId: args.assignmentId,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    if (args.assignmentId) {
      const assignment = await ctx.db.get(args.assignmentId);

      if (
        assignment &&
        assignment.patientId === patient._id &&
        assignment.screeningType === "gad7"
      ) {
        await ctx.db.patch(args.assignmentId, {
          status: "completed",
          completedAt: now,
          updatedAt: now,
        });
      }
    }

    await audit(
      ctx,
      args.clerkUserId,
      "screening.gad7.completed",
      "screening",
      screeningId,
      {
        totalScore: args.totalScore,
        severity: args.severity,
        durationMs: args.durationMs ?? null,
        assignmentId: args.assignmentId ?? null,
      },
    );

    return { screeningId };
  },
});

export const triggerPhq9SafetyAlert = mutation({
  args: {
    clerkUserId: v.string(),
    responses: v.array(screeningResponse),
    totalScore: v.number(),
    q9Score: v.number(),
  },
  handler: async (ctx, args) => {
    const patient = await ensurePatient(ctx, args.clerkUserId);

    if (!patient) {
      throw new Error("Unable to create patient record.");
    }

    const now = Date.now();
    const alertId = await ctx.db.insert("clinicalAlerts", {
      clerkUserId: args.clerkUserId,
      patientId: patient._id,
      alertType: "phq9_q9_positive",
      severity: args.q9Score >= 3 ? "urgent" : "high",
      status: "open",
      message:
        "PHQ-9 item 9 was answered above zero before completion. Clinical team review is needed.",
      q9Score: args.q9Score,
      totalScore: args.totalScore,
      triggeredAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.clerkUserId,
      "clinical_alert.phq9_q9_positive.created",
      "clinicalAlert",
      alertId,
      {
        partial: true,
        q9Score: args.q9Score,
        totalScore: args.totalScore,
        responseCount: args.responses.length,
      },
    );

    return { alertId };
  },
});

export const listPatients = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("patients").order("desc").take(100);
  },
});

export const patientChart = query({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const patient = await ctx.db.get(args.patientId);

    if (!patient) {
      return null;
    }

    const screenings = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("asc")
      .take(100);
    const assignments = await ctx.db
      .query("screeningAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(25);

    return { patient, screenings, assignments };
  },
});

export const assignScreening = mutation({
  args: {
    patientId: v.id("patients"),
    screeningType,
    assignedByClerkUserId: v.string(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const patient = await ctx.db.get(args.patientId);

    if (!patient) {
      throw new Error("Patient not found.");
    }

    const now = Date.now();
    const assignmentId = await ctx.db.insert("screeningAssignments", {
      patientId: args.patientId,
      patientClerkUserId: patient.clerkUserId,
      screeningType: args.screeningType,
      assignedByClerkUserId: args.assignedByClerkUserId,
      status: "assigned",
      reason: args.reason,
      assignedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.assignedByClerkUserId,
      "screening.assigned",
      "screeningAssignment",
      assignmentId,
      {
        patientId: args.patientId,
        screeningType: args.screeningType,
        reason: args.reason ?? null,
      },
    );

    return assignmentId;
  },
});
