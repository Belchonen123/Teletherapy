import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";

import {
  action,
  query,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function canSeeClinicalNotes(role: AppRole) {
  // Admin staff should not see clinical note content per prompt.
  return role === "therapist" || role === "supervisor";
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

async function ensureStaffCanAccessPatient(
  ctx: QueryCtx | MutationCtx,
  actor: Doc<"appUsers">,
  actorClerkUserId: string,
  patientId: Id<"patients">,
) {
  if (!isStaff(actor.role as AppRole)) throw new ConvexError("Forbidden");
  if (actor.role === "supervisor" || actor.role === "admin") return;

  const therapistId = await resolveTherapistIdForActor(ctx, actorClerkUserId);
  if (!therapistId) throw new ConvexError("Forbidden");

  const assignments = await ctx.db
    .query("therapistPatientAssignments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();
  const assigned = assignments.some(
    (assignment) =>
      assignment.active && assignment.therapistId === therapistId,
  );
  if (!assigned) throw new ConvexError("Forbidden");
}

type TimelineEvent = {
  id: string;
  ts: number;
  type:
    | "screening"
    | "note"
    | "treatment_plan"
    | "homework"
    | "crisis"
    | "appointment";
  title: string;
  detail?: string;
  meta?: Record<string, unknown>;
};

function withinRange(ts: number, args: { from?: number; to?: number }) {
  if (args.from && ts < args.from) return false;
  if (args.to && ts > args.to) return false;
  return true;
}

export const timelineForPatient = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    includeTypes: v.optional(v.array(v.string())),
    keyword: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    await ensureStaffCanAccessPatient(
      ctx,
      actor,
      args.actorClerkUserId,
      args.patientId,
    );

    const include = new Set(
      (args.includeTypes ?? []).map((t) => t.toLowerCase()),
    );
    const wantsAll = include.size === 0;
    const allowNotes = canSeeClinicalNotes(actor.role as AppRole);

    const events: TimelineEvent[] = [];

    // Screenings (PHQ-9, GAD-7, C-SSRS)
    if (wantsAll || include.has("screening")) {
      const screenings = await ctx.db
        .query("screenings")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const s of screenings) {
        const ts = s.completedAt ?? s.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `screening:${s._id}`,
          ts,
          type: "screening",
          title: `${String(s.screeningType).toUpperCase()} · ${s.totalScore}`,
          detail: s.interpretation,
          meta: {
            screeningType: s.screeningType,
            totalScore: s.totalScore,
            severity: s.severity,
            highRisk: s.highRisk,
          },
        });
      }
    }

    // Crisis events (alerts / escalations)
    if (wantsAll || include.has("crisis")) {
      const alerts = await ctx.db
        .query("clinicalAlerts")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const a of alerts) {
        const ts = a.triggeredAt ?? a.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `crisis:${a._id}`,
          ts,
          type: "crisis",
          title: `Crisis flag · ${a.alertType}`,
          detail: a.message,
          meta: {
            alertType: a.alertType,
            severity: a.severity,
            resolvedAt: a.resolvedAt ?? null,
            status: a.status,
          },
        });
      }
    }

    // Treatment plans and goal changes
    if (wantsAll || include.has("treatment_plan")) {
      const plans = await ctx.db
        .query("treatmentPlans")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(50);
      for (const p of plans) {
        const ts = p.updatedAt ?? p.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `plan:${p._id}`,
          ts,
          type: "treatment_plan",
          title: `Treatment plan v${p.version} · ${p.status}`,
          detail: p.title,
          meta: {
            status: p.status,
            version: p.version,
            acknowledgedAt: p.patientAcknowledgedAt ?? null,
          },
        });
      }

      const goals = await ctx.db
        .query("treatmentPlanGoals")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const g of goals) {
        const ts = g.updatedAt ?? g.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `goal:${g._id}`,
          ts,
          type: "treatment_plan",
          title: `Goal · ${g.status}`,
          detail: g.title,
          meta: { goalStatus: g.status },
        });
      }
    }

    // Homework completion
    if (wantsAll || include.has("homework")) {
      const assignments = await ctx.db
        .query("homeworkAssignments")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const a of assignments) {
        const ts = a.completedAt ?? a.startedAt ?? a.assignedAt ?? a.createdAt;
        if (!withinRange(ts, args)) continue;
        let title = "Homework";
        try {
          const snap = JSON.parse(a.templateSnapshotJson) as { title?: string };
          title = (a.customTitle ?? snap.title ?? "Homework").slice(0, 140);
        } catch {
          title = (a.customTitle ?? "Homework").slice(0, 140);
        }
        events.push({
          id: `homework:${a._id}`,
          ts,
          type: "homework",
          title: `${a.status.replace("_", " ")} · ${title}`,
          detail: a.instructions ?? undefined,
          meta: { status: a.status, dueAt: a.dueAt ?? null },
        });
      }
    }

    // Notes timeline (redacted for admin)
    if (wantsAll || include.has("note")) {
      const notes = await ctx.db
        .query("notes")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const n of notes) {
        const ts = n.signedAt ?? n.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `note:${n._id}`,
          ts,
          type: "note",
          title: `Note · ${String(n.template ?? n.noteType).toUpperCase()} · ${n.status}`,
          detail: allowNotes
            ? `Type: ${n.noteType} · Status: ${n.status}`
            : "Clinical note (redacted for admin staff).",
          meta: {
            status: n.status,
            template: n.template ?? null,
            noteType: n.noteType,
          },
        });
      }
    }

    // Appointments for no-show / missed sessions indicator (admin can see)
    if (wantsAll || include.has("appointment")) {
      const appts = await ctx.db
        .query("appointments")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(200);
      for (const a of appts) {
        const ts = a.startsAt ?? a.createdAt;
        if (!withinRange(ts, args)) continue;
        events.push({
          id: `appt:${a._id}`,
          ts,
          type: "appointment",
          title: `Appointment · ${a.status}`,
          detail: `${DateTime.fromMillis(a.startsAt, { zone: "utc" }).toISO()} · ${a.visitType}`,
          meta: {
            status: a.status,
            visitType: a.visitType,
            startsAt: a.startsAt,
            endsAt: a.endsAt,
          },
        });
      }
    }

    const keyword = (args.keyword ?? "").trim().toLowerCase();
    const filtered = keyword
      ? events.filter((e) =>
          `${e.title} ${e.detail ?? ""}`.toLowerCase().includes(keyword),
        )
      : events;

    filtered.sort((a, b) => b.ts - a.ts);

    // Risk trend (PHQ-9 scores last 12)
    const phq9 = await ctx.db
      .query("screenings")
      .withIndex("by_patient_type", (q) =>
        q.eq("patientId", args.patientId).eq("screeningType", "phq9"),
      )
      .order("desc")
      .take(12);

    const phq9Trend = phq9
      .slice()
      .reverse()
      .map((s: Doc<"screenings">) => ({
        ts: s.completedAt ?? s.createdAt,
        score: s.totalScore,
      }));

    // Last seen (completed session or scheduled?) We treat "completed" appointment as seen.
    const lastCompleted = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .filter((q) => q.eq(q.field("status"), "completed"))
      .order("desc")
      .first();
    const lastSeenAt = lastCompleted?.endsAt ?? lastCompleted?.startsAt ?? null;

    return {
      events: filtered.slice(0, 500),
      phq9Trend,
      lastSeenAt,
      canSeeClinicalNotes: allowNotes,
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
      max_tokens: 700,
      messages: [{ role: "user", content: args.prompt }],
    }),
  });
  if (!resp.ok) throw new Error(`Anthropic request failed (${resp.status}).`);
  const body = (await resp.json()) as { content?: Array<{ text?: string }> };
  const content = body.content?.[0]?.text;
  if (typeof content !== "string")
    throw new Error("Anthropic response missing text.");
  return content.trim();
}

export const getRecentSessionSummary = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;
    if (!canSeeClinicalNotes(actor.role as AppRole)) return null;
    await ensureStaffCanAccessPatient(
      ctx,
      actor,
      args.actorClerkUserId,
      args.patientId,
    );

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) return null;

    const now = Date.now();
    const cached = await ctx.db
      .query("patientSessionAiSummaries")
      .withIndex("by_patient_expires", (q) =>
        q.eq("patientId", args.patientId).gte("expiresAt", now),
      )
      .order("desc")
      .first();
    if (!cached) return null;
    if (cached.therapistId !== therapistId) return null;

    return cached;
  },
});

export const getSummaryInput = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;
    if (!canSeeClinicalNotes(actor.role as AppRole)) return null;
    await ensureStaffCanAccessPatient(
      ctx,
      actor,
      args.actorClerkUserId,
      args.patientId,
    );

    const therapistId = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!therapistId) return null;

    const notes = await ctx.db
      .query("notes")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);

    const picked = notes.slice(0, 5).map((n: Doc<"notes">) => ({
      noteId: n._id,
      sessionDate: n.signedAt ?? n.createdAt,
      template: n.template ?? "note",
      status: n.status ?? "unknown",
    }));

    const versions: Array<{ noteId: string; text: string }> = [];
    for (const n of picked) {
      const v = await ctx.db
        .query("noteVersions")
        .withIndex("by_note", (q) => q.eq("noteId", n.noteId as Id<"notes">))
        .order("desc")
        .first();
      if (v?.fieldsJson) {
        const blob = JSON.stringify(
          {
            fieldsJson: v.fieldsJson,
            richTextJson: v.richTextJson ?? null,
            template: v.template,
            origin: v.origin ?? "human",
          },
          null,
          2,
        );
        versions.push({ noteId: String(n.noteId), text: blob.slice(0, 4000) });
      }
    }

    return { therapistId, picked, versions };
  },
});

export const generateRecentSessionSummary = action({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const input = await ctx.runQuery(api.patientTimeline.getSummaryInput, {
      actorClerkUserId: args.actorClerkUserId,
      patientId: args.patientId,
    });
    if (!input) throw new ConvexError("Forbidden");
    const { therapistId, picked, versions } = input;

    const model = process.env.ANTHROPIC_NOTES_MODEL ?? "claude-sonnet-4-5";
    const prompt = [
      "You are creating a pre-session clinical refresher for a licensed therapist.",
      "Summarize ONLY what is in the provided note JSON blobs. Do not add facts. Do not diagnose beyond what is stated.",
      "Output:",
      "1) One-paragraph overview of the last 5 sessions",
      "2) Bullet list: key themes and goals",
      "3) Bullet list: risks/flags mentioned (if any)",
      "",
      "Notes (most recent first):",
      JSON.stringify({ sessions: picked, versions }, null, 2),
    ].join("\n");

    const summary = await callClaude({ model, prompt });

    const now = Date.now();
    const expiresAt = now + 6 * 60 * 60 * 1000; // 6h cache
    const summaryJson = JSON.stringify({ sessionNotes: picked, summary });

    await ctx.runMutation(api.patientTimeline._writeRecentSummary, {
      actorClerkUserId: args.actorClerkUserId,
      patientId: args.patientId,
      therapistId,
      model,
      promptVersion: "v1",
      summaryJson,
      expiresAt,
    });

    return { ok: true };
  },
});

export const _writeRecentSummary = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    model: v.string(),
    promptVersion: v.string(),
    summaryJson: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Forbidden");
    if (!canSeeClinicalNotes(actor.role as AppRole))
      throw new ConvexError("Forbidden");
    await ensureStaffCanAccessPatient(
      ctx,
      actor,
      args.actorClerkUserId,
      args.patientId,
    );

    const now = Date.now();
    await ctx.db.insert("patientSessionAiSummaries", {
      patientId: args.patientId,
      therapistId: args.therapistId,
      generatedByClerkUserId: args.actorClerkUserId,
      summaryJson: args.summaryJson,
      model: args.model,
      promptVersion: args.promptVersion,
      createdAt: now,
      expiresAt: args.expiresAt,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "patient_recent_session_summary_generated",
      resourceType: "patient",
      resourceId: args.patientId,
      metadata: JSON.stringify({
        model: args.model,
        promptVersion: args.promptVersion,
      }),
      createdAt: now,
    });

    return { ok: true };
  },
});
