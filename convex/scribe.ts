import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { createAgentEscalation } from "./agentEscalationHelpers";
import {
  agentCostOutcomeFromAction,
  insertAgentCost,
} from "./agentCostHelpers";
import {
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
  sectionKeys,
  type NoteTemplate,
} from "../lib/anthropic/notes/structured-note-draft";
import {
  buildSandboxDraft,
  sandboxNoteSourceRef,
  transcriptConfidence,
} from "../lib/agents/scribe-worker";

// Scribe drafts remain in this Convex mutation so note version writes and
// clinician-review guardrails stay atomic. The worker uses the shared
// draft_soap_note tool contract and mirrors agentActions/agentCost here until
// the note writer is promoted into a runner-native tool.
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

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

async function resolveTherapistIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) return null;
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;
  if (!actor.email) return null;
  const byEmail = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
    .unique();
  return byEmail?._id ?? null;
}

function clampJson(value: unknown, maxLen: number) {
  const raw = JSON.stringify(value ?? {});
  return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
}

async function logScribeAction(
  ctx: MutationCtx,
  args: {
    actionType: string;
    toolSlug?: string;
    outcome: "ok" | "error" | "escalated" | "skipped";
    entityType?: string;
    entityId?: string;
    outputSummary?: string;
    escalationId?: Id<"agentEscalations">;
    confidence?: number;
    createdAt?: number;
  },
) {
  const now = args.createdAt ?? Date.now();
  const actionId = await ctx.db.insert("agentActions", {
    workerSlug: "scribe",
    workflowKey: "notes.sandbox_draft",
    actionType: args.actionType,
    toolSlug: args.toolSlug,
    promptKey: PROMPT_KEY,
    promptVersion: PROMPT_VERSION,
    model: PROMPT_MODEL,
    costCents: 0,
    confidence: args.confidence,
    outcome: args.outcome,
    entityType: args.entityType,
    entityId: args.entityId,
    outputSummary: args.outputSummary,
    escalationId: args.escalationId,
    createdAt: now,
  });
  await insertAgentCost(ctx, {
    workerSlug: "scribe",
    workflowKey: "notes.sandbox_draft",
    entityType: args.entityType,
    entityId: args.entityId,
    model: PROMPT_MODEL,
    actionId,
    costCents: 0,
    outcome: agentCostOutcomeFromAction(args.outcome),
    createdAt: now,
  });
  return actionId;
}

export const createSandboxDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    sandboxTranscript: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Note not found.");
    if (note.status === "signed_final") {
      throw new ConvexError("Signed notes cannot be drafted.");
    }

    if (actor.role === "therapist") {
      const therapistId = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!therapistId || therapistId !== note.therapistId) {
        throw new ConvexError("Not authorized.");
      }
    }

    const session = await ctx.db.get(note.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    const segments = await ctx.db
      .query("transcriptSegments")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", session.appointmentId),
      )
      .order("asc")
      .take(2000);
    const now = Date.now();
    const confidence = transcriptConfidence(segments);

    const sandboxTranscript = args.sandboxTranscript?.trim().slice(0, 14_000);

    if (!segments.length && !sandboxTranscript) {
      const escalationId = await createAgentEscalation(ctx, {
        workerSlug: "scribe",
        workflowKey: "notes.sandbox_draft",
        entityType: "note",
        entityId: String(note._id),
        riskClass: "clinical",
        urgency: "same_day",
        summary: "Scribe could not draft because no transcript is available",
        evidenceJson: JSON.stringify({
          noteId: String(note._id),
          sessionId: String(note.sessionId),
          appointmentId: String(session.appointmentId),
        }),
        recommendedAction:
          "Upload or capture transcript segments before asking Scribe to draft, or write the note manually.",
        assignedRole: "therapist",
        dueAt: now + 24 * 60 * 60 * 1000,
        sourceAlertRef: sandboxNoteSourceRef(note._id),
        createdAt: now,
      });
      await logScribeAction(ctx, {
        actionType: "tool_call",
        toolSlug: "draft_soap_note",
        outcome: "escalated",
        entityType: "note",
        entityId: String(note._id),
        outputSummary: "missing transcript",
        escalationId,
        createdAt: now,
      });
      return { noteVersionId: null, escalationId, confidence };
    }

    const template = (note.template ?? "soap") as NoteTemplate;
    const transcript =
      sandboxTranscript ??
      segments
        .map((segment) => (segment.editedText ?? segment.text).trim())
        .filter(Boolean)
        .slice(-120)
        .join("\n")
        .slice(0, 14_000);
    const draft = buildSandboxDraft({ template, transcript });
    const current = note.currentVersionId
      ? await ctx.db.get(note.currentVersionId)
      : null;
    const nextVersion = (current?.version ?? 0) + 1;
    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template,
      fieldsJson: clampJson(draft.fields, 60_000),
      origin: "ai",
      aiModel: "sandbox-scribe",
      aiPromptVersion: PROMPT_VERSION,
      aiSourceSnippetsJson: clampJson(draft.snippets, 60_000),
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });

    await ctx.db.patch(note._id, {
      currentVersionId: versionId,
      lastAiDraftVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });

    await ctx.db.insert("noteReviewStates", {
      noteId: note._id,
      noteVersionId: versionId,
      template,
      reviewedSections: [],
      aiDraftVersionId: versionId,
      createdAt: now,
      updatedAt: now,
    });

    let escalationId: Id<"agentEscalations"> | undefined;
    if (confidence === "low") {
      escalationId = await createAgentEscalation(ctx, {
        workerSlug: "scribe",
        workflowKey: "notes.sandbox_draft",
        entityType: "note",
        entityId: String(note._id),
        riskClass: "clinical",
        urgency: "same_day",
        summary: "Scribe draft is based on low-confidence transcript segments",
        evidenceJson: JSON.stringify({
          noteId: String(note._id),
          noteVersionId: String(versionId),
          transcriptConfidence: confidence,
        }),
        recommendedAction:
          "Clinician must review transcript evidence carefully before editing or signing.",
        assignedRole: "therapist",
        dueAt: now + 24 * 60 * 60 * 1000,
        sourceAlertRef: sandboxNoteSourceRef(note._id),
        createdAt: now,
      });
    }

    await logScribeAction(ctx, {
      actionType: "tool_call",
      toolSlug: "draft_soap_note",
      confidence:
        confidence === "high" ? 0.95 : confidence === "medium" ? 0.75 : 0.45,
      outcome: escalationId ? "escalated" : "ok",
      entityType: "note",
      entityId: String(note._id),
      outputSummary: `${template.toUpperCase()} sandbox draft v${nextVersion}`,
      escalationId,
      createdAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "scribe.sandbox_draft_created",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({
        noteVersionId: versionId,
        transcriptConfidence: confidence,
        requiredReviewSections: sectionKeys(template),
      }).slice(0, 5000),
      createdAt: now,
    });

    return {
      noteVersionId: versionId,
      escalationId: escalationId ?? null,
      confidence: sandboxTranscript ? "medium" : confidence,
    };
  },
});

export const listOpenStructuredNotes = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 20)));
    let rows = await ctx.db.query("notes").order("desc").take(200);

    if (actor.role === "therapist") {
      const therapistId = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      rows = rows.filter((row) => row.therapistId === therapistId);
    }

    return rows
      .filter((row) => row.status !== "signed_final" && row.status !== "void")
      .slice(0, limit)
      .map((row) => ({
        noteId: row._id,
        sessionId: row.sessionId,
        patientId: row.patientId,
        therapistId: row.therapistId,
        status: row.status,
        template: row.template ?? "soap",
        updatedAt: row.updatedAt,
      }));
  },
});

export const listRecentScribeActivity = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 20)));
    return await ctx.db
      .query("agentActions")
      .withIndex("by_worker_created", (q) => q.eq("workerSlug", "scribe"))
      .order("desc")
      .take(limit);
  },
});
