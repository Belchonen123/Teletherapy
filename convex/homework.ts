import { ConvexError, v } from "convex/values";

import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { api } from "./_generated/api";
import { resolveContextForActor } from "./patientAccess";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  if (!user.email) return null;
  const therapist = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
    .unique();
  return therapist?._id ?? null;
}

type HomeworkField = { id: string; label: string; placeholder?: string };
type HomeworkTemplateShape = { fields: HomeworkField[] };

function defaultTemplates(): Array<{
  key: string;
  title: string;
  modality: Doc<"homeworkTemplates">["modality"];
  description: string;
  template: HomeworkTemplateShape;
}> {
  return [
    {
      key: "cbt_thought_record",
      title: "CBT Thought Record",
      modality: "CBT",
      description:
        "Capture situations, automatic thoughts, emotions, and alternative balanced thoughts.",
      template: {
        fields: [
          { id: "situation", label: "Situation (what happened?)" },
          { id: "thoughts", label: "Automatic thoughts" },
          { id: "emotions", label: "Emotions (0-100%)" },
          { id: "evidence_for", label: "Evidence supporting the thought" },
          { id: "evidence_against", label: "Evidence against the thought" },
          { id: "balanced", label: "Alternative balanced thought" },
          { id: "action", label: "Action step for next time" },
        ],
      },
    },
    {
      key: "dbt_distress_tolerance_tipp",
      title: "DBT Distress Tolerance (TIPP)",
      modality: "DBT",
      description:
        "Plan a TIPP skill practice for crisis moments (Temperature, Intense exercise, Paced breathing, Paired muscle relaxation).",
      template: {
        fields: [
          { id: "trigger", label: "Trigger / urge" },
          { id: "temperature", label: "Temperature step (what will you do?)" },
          { id: "exercise", label: "Intense exercise plan" },
          { id: "breathing", label: "Paced breathing plan" },
          { id: "pmr", label: "Paired muscle relaxation plan" },
          { id: "after", label: "After practice: what changed?" },
        ],
      },
    },
    {
      key: "mindfulness_3_minute_breathing_space",
      title: "Mindfulness (3-minute breathing space)",
      modality: "Mindfulness",
      description:
        "A short grounding practice to build awareness and reduce reactivity.",
      template: {
        fields: [
          { id: "before", label: "Before: what are you noticing right now?" },
          {
            id: "breath",
            label: "During: focus on breath (what did you notice?)",
          },
          { id: "after", label: "After: what feels different?" },
        ],
      },
    },
    {
      key: "behavioral_activation_log",
      title: "Behavioral Activation Log",
      modality: "BehavioralActivation",
      description:
        "Track activities and mood to find what helps and build momentum.",
      template: {
        fields: [
          { id: "activity", label: "Activity" },
          { id: "when", label: "When (date/time)" },
          { id: "mood_before", label: "Mood before (0-10)" },
          { id: "mood_after", label: "Mood after (0-10)" },
          { id: "notes", label: "Notes" },
        ],
      },
    },
    {
      key: "sleep_diary",
      title: "Sleep Diary",
      modality: "Sleep",
      description:
        "Track sleep timing and quality to support sleep improvements over time.",
      template: {
        fields: [
          { id: "bedtime", label: "Bedtime" },
          { id: "wake_time", label: "Wake time" },
          { id: "sleep_latency", label: "Time to fall asleep (minutes)" },
          { id: "awakenings", label: "Night awakenings (count / notes)" },
          { id: "quality", label: "Sleep quality (0-10)" },
          { id: "caffeine", label: "Caffeine / substances (if any)" },
        ],
      },
    },
  ];
}

export const listLibrary = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole)) return [];

    const stored = await ctx.db
      .query("homeworkTemplates")
      .withIndex("by_custom", (q) => q.eq("isCustom", false))
      .take(200);
    const customs = await ctx.db
      .query("homeworkTemplates")
      .withIndex("by_custom", (q) => q.eq("isCustom", true))
      .take(200);

    // If nothing exists yet, return defaults (staff can run bootstrap).
    const all = [...stored, ...customs];
    if (all.length === 0) {
      return defaultTemplates().map((t) => ({
        key: t.key,
        title: t.title,
        modality: t.modality,
        description: t.description,
        templateJson: JSON.stringify(t.template),
        isCustom: false,
      }));
    }

    return all.map((t) => ({
      key: t.key,
      title: t.title,
      modality: t.modality,
      description: t.description,
      templateJson: t.templateJson,
      isCustom: t.isCustom,
    }));
  },
});

export const bootstrapDefaults = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (actor.role !== "admin") throw new ConvexError("Forbidden");

    const existing = await ctx.db.query("homeworkTemplates").take(1);
    if (existing.length) return { ok: true, status: "already_seeded" as const };

    const now = Date.now();
    for (const t of defaultTemplates()) {
      await ctx.db.insert("homeworkTemplates", {
        key: t.key,
        title: t.title,
        modality: t.modality,
        description: t.description,
        templateJson: JSON.stringify(t.template),
        isCustom: false,
        createdByTherapistId: undefined,
        createdAt: now,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "homework_templates_bootstrapped",
      resourceType: "homeworkTemplate",
      resourceId: "default",
      metadata: JSON.stringify({ count: defaultTemplates().length }),
      createdAt: now,
    });

    return { ok: true, status: "seeded" as const };
  },
});

export const createCustomTemplate = mutation({
  args: {
    actorClerkUserId: v.string(),
    title: v.string(),
    description: v.string(),
    fields: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        placeholder: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Forbidden");

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) throw new ConvexError("Therapist profile not found.");

    const now = Date.now();
    const key = `custom_${therapistId}_${now}`;
    const templateJson = JSON.stringify({
      fields: args.fields,
    } satisfies HomeworkTemplateShape);

    await ctx.db.insert("homeworkTemplates", {
      key,
      title: args.title.trim().slice(0, 140),
      modality: "Custom",
      description: args.description.trim().slice(0, 500),
      templateJson,
      isCustom: true,
      createdByTherapistId: therapistId,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "homework_template_created",
      resourceType: "homeworkTemplate",
      resourceId: key,
      metadata: JSON.stringify({ modality: "Custom" }),
      createdAt: now,
    });

    return { ok: true, key };
  },
});

export const assignToPatient = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    templateKey: v.optional(v.string()),
    customTitle: v.optional(v.string()),
    instructions: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    reminderCadenceDays: v.optional(v.number()),
    appointmentId: v.optional(v.id("appointments")),
    sessionId: v.optional(v.id("sessions")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Forbidden");

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) throw new ConvexError("Therapist profile not found.");

    let template: Doc<"homeworkTemplates"> | null = null;
    if (args.templateKey) {
      template = await ctx.db
        .query("homeworkTemplates")
        .withIndex("by_key", (q) => q.eq("key", args.templateKey!))
        .unique();
    }

    const fallback = defaultTemplates().find((t) => t.key === args.templateKey);
    const snapshot = template
      ? {
          title: template.title,
          description: template.description,
          template: JSON.parse(template.templateJson) as HomeworkTemplateShape,
        }
      : fallback
        ? {
            title: fallback.title,
            description: fallback.description,
            template: fallback.template,
          }
        : {
            title: args.customTitle ?? "Homework",
            description: args.instructions ?? "",
            template: { fields: [] } satisfies HomeworkTemplateShape,
          };

    const now = Date.now();
    const assignmentId = await ctx.db.insert("homeworkAssignments", {
      patientId: args.patientId,
      therapistId,
      appointmentId: args.appointmentId,
      sessionId: args.sessionId,
      assignedByClerkUserId: args.actorClerkUserId,
      templateKey: args.templateKey,
      templateSnapshotJson: JSON.stringify(snapshot),
      customTitle: args.customTitle?.trim().slice(0, 140),
      instructions: args.instructions?.trim().slice(0, 2000),
      status: "not_started",
      assignedAt: now,
      dueAt: args.dueAt,
      startedAt: undefined,
      completedAt: undefined,
      reminderCadenceDays: Math.max(
        1,
        Math.min(14, args.reminderCadenceDays ?? 2),
      ),
      lastReminderSentAt: undefined,
      aiSummaryStatus: undefined,
      aiSummary: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "homework_assigned",
      resourceType: "homeworkAssignment",
      resourceId: assignmentId,
      metadata: JSON.stringify({
        patientId: args.patientId,
        templateKey: args.templateKey ?? null,
      }),
      createdAt: now,
    });

    return { ok: true, assignmentId };
  },
});

export const updateAssignmentForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    assignmentId: v.id("homeworkAssignments"),
    customTitle: v.optional(v.string()),
    instructions: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    clearDueAt: v.optional(v.boolean()),
    status: v.optional(
      v.union(
        v.literal("not_started"),
        v.literal("started"),
        v.literal("completed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Forbidden");

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) throw new ConvexError("Therapist profile not found.");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment) throw new ConvexError("Not found");
    if (assignment.therapistId !== therapistId)
      throw new ConvexError("Forbidden");

    const now = Date.now();
    const patch: Partial<Doc<"homeworkAssignments">> = { updatedAt: now };

    if (typeof args.customTitle === "string") {
      patch.customTitle = args.customTitle.trim().slice(0, 140) || undefined;
    }
    if (typeof args.instructions === "string") {
      patch.instructions = args.instructions.trim().slice(0, 2000) || undefined;
    }
    if (args.clearDueAt) {
      patch.dueAt = undefined;
    } else if (typeof args.dueAt === "number") {
      patch.dueAt = args.dueAt;
    }

    if (args.status) {
      patch.status = args.status;
      if (args.status === "completed") {
        patch.completedAt = assignment.completedAt ?? now;
        patch.aiSummaryStatus = assignment.aiSummaryStatus ?? "pending";
      } else {
        patch.completedAt = undefined;
      }
      if (args.status === "started") {
        patch.startedAt = assignment.startedAt ?? now;
      }
      if (args.status === "not_started") {
        patch.startedAt = undefined;
      }
    }

    await ctx.db.patch(args.assignmentId, patch);
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "homework_assignment_updated",
      resourceType: "homeworkAssignment",
      resourceId: args.assignmentId,
      metadata: JSON.stringify({
        patientId: assignment.patientId,
        status: args.status ?? assignment.status,
      }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const listForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (actor.role !== "patient") return [];

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId) return [];

    const items = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(50);

    return items.map((a) => ({
      _id: a._id,
      status: a.status,
      assignedAt: a.assignedAt,
      dueAt: a.dueAt,
      startedAt: a.startedAt,
      completedAt: a.completedAt,
      templateKey: a.templateKey,
      customTitle: a.customTitle,
      templateSnapshotJson: a.templateSnapshotJson,
      instructions: a.instructions,
      aiSummaryStatus: a.aiSummaryStatus,
      aiSummary: a.aiSummary,
    }));
  },
});

export const listMineForPatient = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const context = await resolveContextForActor(ctx, args.actorClerkUserId);

    if (!context.allowed || !context.patientId) {
      return [];
    }

    const items = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId!))
      .order("desc")
      .take(50);

    return items.map((a) => ({
      _id: a._id,
      status: a.status,
      assignedAt: a.assignedAt,
      dueAt: a.dueAt,
      startedAt: a.startedAt,
      completedAt: a.completedAt,
      templateKey: a.templateKey,
      customTitle: a.customTitle,
      templateSnapshotJson: a.templateSnapshotJson,
      instructions: a.instructions,
      aiSummaryStatus: a.aiSummaryStatus,
      aiSummary: a.aiSummary,
    }));
  },
});

export const getAssignmentForPatient = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    assignmentId: v.id("homeworkAssignments"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (actor.role !== "patient") return null;

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId) return null;

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment || assignment.patientId !== args.patientId) return null;

    const entries = await ctx.db
      .query("homeworkEntries")
      .withIndex("by_assignment", (q) =>
        q.eq("assignmentId", args.assignmentId),
      )
      .order("asc")
      .take(200);

    return { assignment, entries };
  },
});

export const markStarted = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    assignmentId: v.id("homeworkAssignments"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (actor.role !== "patient") throw new ConvexError("Forbidden");

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Forbidden");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment || assignment.patientId !== args.patientId)
      throw new ConvexError("Not found");

    const now = Date.now();
    if (assignment.status === "not_started") {
      await ctx.db.patch(args.assignmentId, {
        status: "started",
        startedAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("homeworkEntries", {
        assignmentId: args.assignmentId,
        patientId: args.patientId,
        actorClerkUserId: args.actorClerkUserId,
        kind: "status_change",
        payloadJson: JSON.stringify({ from: "not_started", to: "started" }),
        createdAt: now,
        updatedAt: now,
      });
    }

    return { ok: true };
  },
});

export const saveResponses = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    assignmentId: v.id("homeworkAssignments"),
    responses: v.array(v.object({ fieldId: v.string(), value: v.string() })),
    journalNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (actor.role !== "patient") throw new ConvexError("Forbidden");

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Forbidden");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment || assignment.patientId !== args.patientId)
      throw new ConvexError("Not found");

    const now = Date.now();
    await ctx.db.insert("homeworkEntries", {
      assignmentId: args.assignmentId,
      patientId: args.patientId,
      actorClerkUserId: args.actorClerkUserId,
      kind: "response",
      payloadJson: JSON.stringify({ responses: args.responses }),
      createdAt: now,
      updatedAt: now,
    });

    if (args.journalNote?.trim()) {
      await ctx.db.insert("homeworkEntries", {
        assignmentId: args.assignmentId,
        patientId: args.patientId,
        actorClerkUserId: args.actorClerkUserId,
        kind: "journal",
        payloadJson: JSON.stringify({
          note: args.journalNote.trim().slice(0, 4000),
        }),
        createdAt: now,
        updatedAt: now,
      });
    }

    // Bump assignment updatedAt and mark started if needed.
    const patch: Partial<Doc<"homeworkAssignments">> = { updatedAt: now };
    if (assignment.status === "not_started") {
      patch.status = "started";
      patch.startedAt = now;
    }
    await ctx.db.patch(args.assignmentId, patch);

    return { ok: true };
  },
});

export const markCompleted = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    assignmentId: v.id("homeworkAssignments"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (actor.role !== "patient") throw new ConvexError("Forbidden");

    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId)
      throw new ConvexError("Forbidden");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment || assignment.patientId !== args.patientId)
      throw new ConvexError("Not found");

    const now = Date.now();
    await ctx.db.patch(args.assignmentId, {
      status: "completed",
      completedAt: now,
      updatedAt: now,
      aiSummaryStatus: "pending",
    });
    await ctx.db.insert("homeworkEntries", {
      assignmentId: args.assignmentId,
      patientId: args.patientId,
      actorClerkUserId: args.actorClerkUserId,
      kind: "status_change",
      payloadJson: JSON.stringify({ to: "completed" }),
      createdAt: now,
      updatedAt: now,
    });

    return { ok: true };
  },
});

export const listForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole)) return [];

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) return [];

    const base = ctx.db
      .query("homeworkAssignments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId));
    const filtered = args.patientId
      ? base.filter((q) => q.eq(q.field("patientId"), args.patientId))
      : base;
    const items = await filtered.order("desc").take(50);

    return items.map((a) => ({
      _id: a._id,
      patientId: a.patientId,
      status: a.status,
      assignedAt: a.assignedAt,
      completedAt: a.completedAt,
      dueAt: a.dueAt,
      templateKey: a.templateKey,
      customTitle: a.customTitle,
      instructions: a.instructions,
      templateSnapshotJson: a.templateSnapshotJson,
      aiSummaryStatus: a.aiSummaryStatus,
      aiSummary: a.aiSummary,
    }));
  },
});

export const summaryForAppointment = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) return null;

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;
    if (appt.therapistId !== therapistId) return null;

    const patientId = appt.patientId as Id<"patients">;

    const now = Date.now();
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

    const assignments = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .filter((q) => q.gte(q.field("assignedAt"), sevenDaysAgo))
      .order("desc")
      .take(50);

    const open = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patientId).eq("status", "started"),
      )
      .order("desc")
      .take(50);

    const openNotStarted = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patientId).eq("status", "not_started"),
      )
      .order("desc")
      .take(50);

    const recentCompleted = assignments
      .filter(
        (a) => a.status === "completed" && (a.completedAt ?? 0) >= sevenDaysAgo,
      )
      .slice(0, 5)
      .map((a) => {
        let title = "Homework";
        try {
          const snap = JSON.parse(a.templateSnapshotJson) as { title?: string };
          title = (a.customTitle ?? snap.title ?? "Homework").slice(0, 140);
        } catch {
          title = (a.customTitle ?? "Homework").slice(0, 140);
        }
        return {
          assignmentId: a._id,
          title,
          completedAt: a.completedAt ?? null,
          aiSummaryStatus: a.aiSummaryStatus ?? null,
        };
      });

    const assignedLast7 = assignments.length;
    const completedLast7 = assignments.filter(
      (a) => a.status === "completed",
    ).length;

    return {
      patientId,
      assignedLast7,
      completedLast7,
      openCount: open.length + openNotStarted.length,
      recentCompleted,
    };
  },
});

function mustConfirmBaa() {
  return (
    (process.env.ANTHROPIC_BAA_CONFIRMED ?? "false").toLowerCase() === "true"
  );
}

async function callClaude(args: { model: string; prompt: string }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  if (!mustConfirmBaa())
    throw new Error(
      "Anthropic BAA not confirmed (set ANTHROPIC_BAA_CONFIRMED=true).",
    );

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: args.model,
      max_tokens: 400,
      messages: [{ role: "user", content: args.prompt }],
    }),
  });
  if (!resp.ok) {
    throw new Error(`Anthropic request failed (${resp.status}).`);
  }
  const body = (await resp.json()) as { content?: Array<{ text?: string }> };
  const content = body.content?.[0]?.text;
  if (typeof content !== "string")
    throw new Error("Anthropic response missing text.");
  return content.trim();
}

export const getSummaryContextForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    assignmentId: v.id("homeworkAssignments"),
  },
  handler: async (ctx, args) => {
    const actorRow = await getAppUser(ctx, args.actorClerkUserId);
    if (!actorRow || actorRow.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actorRow.role as AppRole)) throw new ConvexError("Forbidden");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment) throw new ConvexError("Not found");

    const entries = await ctx.db
      .query("homeworkEntries")
      .withIndex("by_assignment", (q) =>
        q.eq("assignmentId", args.assignmentId),
      )
      .order("asc")
      .take(200);

    return { assignment, entries };
  },
});

export const writeSummary = mutation({
  args: {
    actorClerkUserId: v.string(),
    assignmentId: v.id("homeworkAssignments"),
    summary: v.string(),
    status: v.union(v.literal("generated"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    const actorRow = await getAppUser(ctx, args.actorClerkUserId);
    if (!actorRow || actorRow.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actorRow.role as AppRole)) throw new ConvexError("Forbidden");

    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment) throw new ConvexError("Not found");

    const now = Date.now();
    await ctx.db.patch(args.assignmentId, {
      aiSummary: args.summary.slice(0, 8000),
      aiSummaryStatus: args.status,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "homework_ai_summary_written",
      resourceType: "homeworkAssignment",
      resourceId: args.assignmentId,
      metadata: JSON.stringify({ status: args.status }),
      createdAt: now,
    });

    return { ok: true };
  },
});

export const generateAiSummary = action({
  args: {
    actorClerkUserId: v.string(),
    assignmentId: v.id("homeworkAssignments"),
  },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(api.homework.getSummaryContextForStaff, {
      actorClerkUserId: args.actorClerkUserId,
      assignmentId: args.assignmentId,
    });
    const assignment = context.assignment;
    const entries = context.entries as Doc<"homeworkEntries">[];

    const snapshot = JSON.parse(assignment.templateSnapshotJson) as {
      title: string;
      description: string;
      template: HomeworkTemplateShape;
    };

    const transcript = entries
      .map((e: Doc<"homeworkEntries">) => {
        try {
          const payload = JSON.parse(e.payloadJson);
          if (e.kind === "response") {
            return `Responses: ${JSON.stringify(payload.responses).slice(0, 2000)}`;
          }
          if (e.kind === "journal") {
            return `Journal: ${String(payload.note ?? "").slice(0, 2000)}`;
          }
          return `Event: ${e.kind}`;
        } catch {
          return `Event: ${e.kind}`;
        }
      })
      .join("\n");

    const model =
      process.env.ANTHROPIC_NOTES_MODEL ?? "claude-3-5-sonnet-latest";
    const prompt = [
      "You are helping a licensed therapist quickly review patient-completed therapy homework.",
      "Create a concise, clinically neutral summary. Do not add new facts. Do not diagnose. Do not mention HIPAA.",
      "Output format:",
      "1) What the patient completed",
      "2) Notable patterns (thoughts/emotions/behaviors) explicitly present",
      "3) Opportunities for next session (questions to ask, themes to explore)",
      "",
      `Homework: ${snapshot.title}`,
      `Description: ${snapshot.description}`,
      "",
      "Patient entries:",
      transcript,
    ].join("\n");

    try {
      const summary = await callClaude({ model, prompt });
      await ctx.runMutation(api.homework.writeSummary, {
        actorClerkUserId: args.actorClerkUserId,
        assignmentId: args.assignmentId,
        summary,
        status: "generated",
      });
      return { ok: true, status: "generated" as const };
    } catch (err) {
      await ctx.runMutation(api.homework.writeSummary, {
        actorClerkUserId: args.actorClerkUserId,
        assignmentId: args.assignmentId,
        summary: "",
        status: "failed",
      });
      return {
        ok: false,
        status: "failed" as const,
        error: err instanceof Error ? err.message : "AI summary failed.",
      };
    }
  },
});
