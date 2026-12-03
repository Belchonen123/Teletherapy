import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  closeAgentEscalation,
  createAgentEscalation,
} from "./agentEscalationHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  devRole?: AppRole,
) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  const role = (devRole ?? user.role) as AppRole;
  if (!isStaff(role)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role, therapistId: byClerk._id };

  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail)
      return { role, therapistId: byEmail._id };
  }
  return { role, therapistId: null };
}

function isAssociate(t: Doc<"therapists">) {
  return (t.clinicianLevel ?? "licensed") === "associate";
}

export const getReviewForNote = query({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;

    const note = await ctx.db.get(args.noteId);
    if (!note) return null;

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId) return null;

    // Associate can see their own review; supervisor/admin can see if involved.
    const therapistId = resolved.therapistId;
    const review = await ctx.db
      .query("supervisionNoteReviews")
      .withIndex("by_note", (q) => q.eq("noteId", args.noteId))
      .order("desc")
      .first();

    if (!review) return null;

    const allowed =
      therapistId === review.associateTherapistId ||
      therapistId === review.supervisorTherapistId ||
      actor.role === "admin";

    if (!allowed) return null;

    return review;
  },
});

export const listQueueForSupervisor = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = (args.devRole ?? actor.role) as AppRole;
    if (effectiveRole !== "supervisor" && effectiveRole !== "admin") return [];

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
      args.devRole,
    );
    if (!resolved?.therapistId) return [];

    const status = args.status ?? "pending";

    const reviews = await ctx.db
      .query("supervisionNoteReviews")
      .withIndex("by_supervisor_status", (q) =>
        q
          .eq("supervisorTherapistId", resolved.therapistId!)
          .eq("status", status),
      )
      .order("asc")
      .take(200);

    const now = Date.now();
    const patientIds = Array.from(new Set(reviews.map((r) => r.patientId)));
    const patients = await Promise.all(patientIds.map((id) => ctx.db.get(id)));
    const patientById = new Map(
      patients.filter(Boolean).map((p) => [p!._id, p!]),
    );

    const associates = await Promise.all(
      Array.from(new Set(reviews.map((r) => r.associateTherapistId))).map(
        (id) => ctx.db.get(id),
      ),
    );
    const assocById = new Map(
      associates.filter(Boolean).map((t) => [t!._id, t!]),
    );

    const sessions = await Promise.all(
      reviews.map((r) => ctx.db.get(r.sessionId)),
    );
    const sessionById = new Map(
      sessions.filter(Boolean).map((s) => [s!._id, s!]),
    );

    return reviews.map((r) => {
      const patient = patientById.get(r.patientId);
      const associate = assocById.get(r.associateTherapistId);
      const ageHours = (now - r.submittedAt) / 3600000;
      const windowHours = (associate?.supervisionReviewWindowHours ??
        72) as number;
      const overdue = ageHours >= windowHours;
      const session = sessionById.get(r.sessionId);
      return {
        reviewId: r._id,
        noteId: r.noteId,
        patientId: r.patientId,
        patientDisplayName: patient?.displayName ?? "Patient",
        sessionId: r.sessionId,
        sessionDate: session?.endedAt ?? session?.startedAt ?? null,
        associateTherapistId: r.associateTherapistId,
        associateDisplayName: associate?.displayName ?? "Associate clinician",
        status: r.status,
        submittedAt: r.submittedAt,
        ageHours,
        windowHours,
        overdue,
      };
    });
  },
});

export const _createForNote = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    noteVersionId: v.id("noteVersions"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "therapist")
      throw new ConvexError("Only therapists can submit supervision.");

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId)
      throw new ConvexError("Therapist profile not found.");

    const therapist = await ctx.db.get(resolved.therapistId);
    if (!therapist) throw new ConvexError("Therapist profile not found.");
    if (!isAssociate(therapist))
      throw new ConvexError("Supervision not required for this clinician.");
    if (!therapist.supervisorTherapistId)
      throw new ConvexError("No designated supervisor set for this clinician.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    if (note.therapistId !== therapist._id)
      throw new ConvexError("Not authorized.");
    if (note.status !== "draft")
      throw new ConvexError("Note must be draft to submit.");

    const version = await ctx.db.get(args.noteVersionId);
    if (!version || version.noteId !== note._id)
      throw new ConvexError("Invalid version.");

    const now = Date.now();
    const reviewId = await ctx.db.insert("supervisionNoteReviews", {
      noteId: note._id,
      noteVersionId: version._id,
      patientId: note.patientId,
      sessionId: note.sessionId,
      associateTherapistId: therapist._id,
      supervisorTherapistId: therapist.supervisorTherapistId,
      status: "pending",
      submittedByClerkUserId: args.actorClerkUserId,
      submittedAt: now,
      supervisorClerkUserId: undefined,
      supervisorComments: undefined,
      supervisorSignedAt: undefined,
      supervisorIpAddress: undefined,
      timeToDecisionMs: undefined,
      supervisorEdited: undefined,
      editDeltaChars: undefined,
      createdAt: now,
      updatedAt: now,
    });

    const escalationId = await createAgentEscalation(ctx, {
      workerSlug: "scribe",
      workflowKey: "note.supervisor_review",
      entityType: "note",
      entityId: String(note._id),
      riskClass: "clinical",
      urgency: "same_day",
      summary: "Supervisor note review required",
      evidenceJson: JSON.stringify({
        reviewId: String(reviewId),
        noteId: String(note._id),
        noteVersionId: String(version._id),
        sessionId: String(note.sessionId),
        patientId: String(note.patientId),
        associateTherapistId: String(therapist._id),
        supervisorTherapistId: String(therapist.supervisorTherapistId),
      }),
      recommendedAction:
        "Review the submitted note, approve/cosign or reject with revision comments.",
      assignedRole: "supervisor",
      dueAt: now + 24 * 60 * 60 * 1000,
      sourceAlertRef: `supervisionNoteReviews:${String(reviewId)}`,
      createdAt: now,
    });
    await ctx.db.patch(reviewId, { escalationId, updatedAt: now });

    await ctx.db.patch(note._id, {
      status: "awaiting_supervisor_review",
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "supervision.submitted",
      resourceType: "supervisionReview",
      resourceId: String(reviewId),
      metadata: JSON.stringify({ noteId: String(note._id) }),
      createdAt: now,
    });

    return { reviewId };
  },
});

export const supervisorReject = mutation({
  args: {
    actorClerkUserId: v.string(),
    reviewId: v.id("supervisionNoteReviews"),
    comments: v.string(),
    ipAddress: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "supervisor" && actor.role !== "admin")
      throw new ConvexError("Forbidden");

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId)
      throw new ConvexError("Therapist profile not found.");

    const review = await ctx.db.get(args.reviewId);
    if (!review) throw new ConvexError("Not found.");
    if (review.status !== "pending")
      throw new ConvexError("Review already decided.");
    if (
      actor.role !== "admin" &&
      review.supervisorTherapistId !== resolved.therapistId
    )
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(review.noteId);
    if (!note) throw new ConvexError("Note not found.");

    const now = Date.now();
    await ctx.db.patch(args.reviewId, {
      status: "rejected",
      supervisorClerkUserId: args.actorClerkUserId,
      supervisorComments: args.comments.trim().slice(0, 3000),
      supervisorSignedAt: now,
      supervisorIpAddress: args.ipAddress,
      timeToDecisionMs: now - review.submittedAt,
      updatedAt: now,
    });

    // Return note to draft for associate revision.
    await ctx.db.patch(note._id, { status: "draft", updatedAt: now });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "supervision.rejected",
      resourceType: "supervisionReview",
      resourceId: String(review._id),
      createdAt: now,
    });

    await closeAgentEscalation(ctx, {
      escalationId: review.escalationId,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: "Supervisor rejected note review with comments.",
      closedAt: now,
    });

    return { ok: true };
  },
});

export const supervisorApproveAndCosign = mutation({
  args: {
    actorClerkUserId: v.string(),
    reviewId: v.id("supervisionNoteReviews"),
    comments: v.optional(v.string()),
    ipAddress: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "supervisor" && actor.role !== "admin")
      throw new ConvexError("Forbidden");

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId)
      throw new ConvexError("Therapist profile not found.");

    const review = await ctx.db.get(args.reviewId);
    if (!review) throw new ConvexError("Not found.");
    if (review.status !== "pending")
      throw new ConvexError("Review already decided.");
    if (
      actor.role !== "admin" &&
      review.supervisorTherapistId !== resolved.therapistId
    )
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(review.noteId);
    if (!note) throw new ConvexError("Note not found.");
    if (!note.currentVersionId) throw new ConvexError("Missing note version.");

    const submittedVersion = await ctx.db.get(review.noteVersionId);
    const currentVersion = await ctx.db.get(note.currentVersionId);
    if (!submittedVersion || !currentVersion)
      throw new ConvexError("Missing note versions.");

    const now = Date.now();
    const deltaChars =
      Math.abs(
        (currentVersion.fieldsJson?.length ?? 0) -
          (submittedVersion.fieldsJson?.length ?? 0),
      ) +
      Math.abs(
        (currentVersion.richTextJson?.length ?? 0) -
          (submittedVersion.richTextJson?.length ?? 0),
      );

    await ctx.db.patch(review._id, {
      status: "approved",
      supervisorClerkUserId: args.actorClerkUserId,
      supervisorComments: args.comments?.trim().slice(0, 3000),
      supervisorSignedAt: now,
      supervisorIpAddress: args.ipAddress,
      timeToDecisionMs: now - review.submittedAt,
      supervisorEdited: note.currentVersionId !== review.noteVersionId,
      editDeltaChars: deltaChars,
      updatedAt: now,
    });

    // Co-sign: finalize note with supervisor signature (and keep associate as author in metadata).
    await ctx.db.patch(note._id, {
      status: "signed_final",
      signedAt: now,
      signedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.db.patch(note.currentVersionId, {
      signedAt: now,
      signedByClerkUserId: args.actorClerkUserId,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "supervision.approved_and_cosigned",
      resourceType: "supervisionReview",
      resourceId: String(review._id),
      metadata: JSON.stringify({
        noteId: String(note._id),
        supervisorEdited: note.currentVersionId !== review.noteVersionId,
      }),
      createdAt: now,
    });

    await closeAgentEscalation(ctx, {
      escalationId: review.escalationId,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: "Supervisor approved and cosigned note review.",
      closedAt: now,
    });

    return { ok: true };
  },
});

export const supervisionLogForAssociate = query({
  args: {
    actorClerkUserId: v.string(),
    associateTherapistId: v.id("therapists"),
    fromIso: v.optional(v.string()),
    toIso: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "supervisor" && actor.role !== "admin")
      throw new ConvexError("Forbidden");

    const fromMs = args.fromIso
      ? Date.parse(args.fromIso)
      : Date.now() - 180 * 24 * 60 * 60 * 1000;
    const toMs = args.toIso ? Date.parse(args.toIso) : Date.now();

    const rows = await ctx.db
      .query("supervisionNoteReviews")
      .withIndex("by_associate", (q) =>
        q.eq("associateTherapistId", args.associateTherapistId),
      )
      .filter((q) => q.gte(q.field("submittedAt"), fromMs))
      .filter((q) => q.lte(q.field("submittedAt"), toMs))
      .order("asc")
      .take(500);

    return rows.map((r) => ({
      reviewId: r._id,
      noteId: r.noteId,
      patientId: r.patientId,
      status: r.status,
      submittedAt: r.submittedAt,
      supervisorSignedAt: r.supervisorSignedAt ?? null,
      timeToDecisionMs: r.timeToDecisionMs ?? null,
      supervisorComments: r.supervisorComments ?? null,
      supervisorEdited: r.supervisorEdited ?? null,
      editDeltaChars: r.editDeltaChars ?? null,
    }));
  },
});
