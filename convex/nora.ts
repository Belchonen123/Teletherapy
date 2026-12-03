import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createAgentEscalation } from "./agentEscalationHelpers";
import {
  sandboxRoomUrl,
  scoreTherapistMatch,
} from "../lib/agents/nora-worker";

// Nora still writes appointments, sessions, and reminder records directly in
// Convex to preserve scheduling invariants. Runner alignment is currently via
// typed tool contracts and uniform action/cost logging; the booking mutation can
// move behind runner.callTool once slot holding and rollback are centralized.
type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type VisitType = "initial" | "individual" | "family" | "group";
type Modality = "telehealth" | "in_person";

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

function dayStartLocalish(ms: number) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function isoDate(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function nextBusinessSlot() {
  const date = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
  }
  date.setHours(10, 0, 0, 0);
  return date.getTime();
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
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

async function createEscalation(args: {
  ctx: MutationCtx;
  patientId: Id<"patients">;
  summary: string;
  evidence: Record<string, unknown>;
  recommendedAction: string;
}) {
  const now = Date.now();
  return await createAgentEscalation(args.ctx, {
    workerSlug: "nora",
    workflowKey: "booking.sandbox_review",
    entityType: "patient",
    entityId: String(args.patientId),
    riskClass: "technical",
    urgency: "same_day",
    summary: args.summary,
    evidenceJson: JSON.stringify(args.evidence),
    recommendedAction: args.recommendedAction,
    assignedRole: "admin",
    dueAt: now + 24 * 60 * 60 * 1000,
    sourceAlertRef: `patients:${String(args.patientId)}:nora`,
    createdAt: now,
  });
}

export const rankTherapistsForPatient = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    specialty: v.optional(v.string()),
    language: v.optional(v.string()),
    insurance: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");

    const limit = Math.max(1, Math.min(20, Math.floor(args.limit ?? 8)));
    const therapists = await ctx.db
      .query("therapists")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();

    const ranked = therapists
      .map((therapist) =>
        scoreTherapistMatch(
          {
            therapistId: therapist._id,
            displayName: therapist.displayName,
            specialties: therapist.specialties ?? [],
            languages: therapist.languages ?? [],
            acceptedInsurance: therapist.acceptedInsurance ?? [],
            acceptingNewPatients: therapist.acceptingNewPatients,
          },
          {
            specialty: args.specialty,
            language: args.language,
            insurance: args.insurance,
          },
        ),
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    const now = Date.now();
    const existing = await ctx.db
      .query("therapistMatchCaches")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .unique();
    const cachePatch = {
      clerkUserId: args.actorClerkUserId,
      patientId: args.patientId,
      hardConstraints: {
        stateOfResidence: undefined,
        insurance: args.insurance,
        acceptingNewPatientsOnly: true,
      },
      model: "nora_sandbox_rules_v1",
      matches: ranked,
      expiresAt: now + 24 * 60 * 60 * 1000,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, cachePatch);
    } else {
      await ctx.db.insert("therapistMatchCaches", {
        ...cachePatch,
        createdAt: now,
      });
    }

    let escalationId: Id<"agentEscalations"> | undefined;
    if (ranked.length === 0 || ranked[0]!.score < 50) {
      escalationId = await createEscalation({
        ctx,
        patientId: args.patientId,
        summary: "Nora could not find a confident therapist match",
        evidence: {
          patientId: String(args.patientId),
          specialty: args.specialty ?? null,
          language: args.language ?? null,
          insurance: args.insurance ?? null,
          matchCount: ranked.length,
          topScore: ranked[0]?.score ?? null,
        },
        recommendedAction:
          "Review therapist directory filters and set a manual matching override.",
      });
    }

    await ctx.db.insert("agentActions", {
      workerSlug: "nora",
      workflowKey: "matching.rank",
      actionType: "tool_call",
      toolSlug: "rank_matches",
      costCents: 0,
      outcome: escalationId ? "escalated" : "ok",
      entityType: "patient",
      entityId: String(args.patientId),
      outputSummary: `${ranked.length} ranked matches`,
      escalationId,
      createdAt: now,
    });

    await audit(ctx, args.actorClerkUserId, "nora.matches_ranked", "patient", String(args.patientId), {
      matchCount: ranked.length,
      escalationId: escalationId ? String(escalationId) : null,
    });

    return { matches: ranked, escalationId: escalationId ?? null };
  },
});

export const bookSandboxVisit = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    startUtcMs: v.optional(v.number()),
    durationMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");
    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || therapist.status !== "active") {
      throw new ConvexError("Therapist is not active.");
    }

    const minutes = Math.max(
      15,
      Math.min(180, Math.floor(args.durationMinutes ?? 50)),
    );
    const startsAt = Math.floor(args.startUtcMs ?? nextBusinessSlot());
    const endsAt = startsAt + minutes * 60 * 1000;
    const now = Date.now();

    const conflicts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.lt(q.field("startsAt"), endsAt))
      .filter((q) => q.gt(q.field("endsAt"), startsAt))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .collect();

    if (conflicts.length > 0) {
      const escalationId = await createEscalation({
        ctx,
        patientId: args.patientId,
        summary: "Nora found a scheduling conflict",
        evidence: {
          patientId: String(args.patientId),
          therapistId: String(args.therapistId),
          startsAt,
          endsAt,
          conflictCount: conflicts.length,
        },
        recommendedAction:
          "Pick another slot or manually resolve the therapist schedule conflict.",
      });
      await ctx.db.insert("agentActions", {
        workerSlug: "nora",
        workflowKey: "booking.sandbox_review",
        actionType: "tool_call",
        toolSlug: "book_appointment",
        costCents: 0,
        outcome: "escalated",
        entityType: "patient",
        entityId: String(args.patientId),
        outputSummary: "booking conflict",
        escalationId,
        createdAt: now,
      });
      return { appointmentId: null, sessionId: null, escalationId };
    }

    const appointmentId = await ctx.db.insert("appointments", {
      patientId: args.patientId,
      therapistId: args.therapistId,
      startsAt,
      endsAt,
      durationMinutes: minutes,
      modality: args.modality as Modality,
      status: "scheduled",
      visitType: args.visitType as VisitType,
      bookedByClerkUserId: args.actorClerkUserId,
      confirmationEmailStatus: "pending",
      confirmationSmsStatus: "pending",
      createdAt: now,
      updatedAt: now,
    });

    const sessionId = await ctx.db.insert("sessions", {
      appointmentId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      status: "pending",
      waitingRoomStatus: "not_waiting",
      consentVersion: "telehealth_video_v1_2026-05-07",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(sessionId, {
      dailyRoomUrl: sandboxRoomUrl(sessionId),
      dailyRoomName: `nora_sandbox_${String(sessionId)}`,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, api.reminders.scheduleForAppointment, {
      appointmentId,
    });

    await ctx.db.insert("agentActions", {
      workerSlug: "nora",
      workflowKey: "booking.sandbox_review",
      actionType: "tool_call",
      toolSlug: "book_appointment",
      costCents: 0,
      outcome: "ok",
      entityType: "appointment",
      entityId: String(appointmentId),
      outputSummary: "sandbox appointment booked",
      createdAt: now,
    });

    await ctx.db.insert("agentActions", {
      workerSlug: "nora",
      workflowKey: "video_room.sandbox_setup",
      actionType: "tool_call",
      toolSlug: "create_video_room",
      costCents: 0,
      outcome: "ok",
      entityType: "session",
      entityId: String(sessionId),
      outputSummary: "sandbox video room attached",
      createdAt: now,
    });

    await ctx.db.insert("agentActions", {
      workerSlug: "nora",
      workflowKey: "reminders.schedule",
      actionType: "tool_call",
      toolSlug: "schedule_visit_reminders",
      costCents: 0,
      outcome: "ok",
      entityType: "appointment",
      entityId: String(appointmentId),
      outputSummary: "existing reminder scheduler queued",
      createdAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "nora.sandbox_visit_booked",
      "appointment",
      String(appointmentId),
      {
        patientId: args.patientId,
        therapistId: args.therapistId,
        startsAt,
        dateIso: isoDate(dayStartLocalish(startsAt)),
        sessionId,
      },
    );

    return { appointmentId, sessionId, escalationId: null };
  },
});

export const listRecentNoraActivity = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 20)));
    const actions = await ctx.db
      .query("agentActions")
      .withIndex("by_worker_created", (q) => q.eq("workerSlug", "nora"))
      .order("desc")
      .take(limit);

    return actions;
  },
});
