import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function isLegalAdmin(user: Doc<"appUsers">) {
  // Placeholder: keep legal admin as a scoped admin. We'll add a UI later to manage this flag.
  return user.role === "admin" && user.legalAdmin === true;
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
  if (!isStaff(user.role as AppRole)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk)
    return { role: user.role as AppRole, therapistId: byClerk._id, user };

  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail)
      return { role: user.role as AppRole, therapistId: byEmail._id, user };
  }
  return { role: user.role as AppRole, therapistId: null, user };
}

function normalizeState(state: string | undefined) {
  const s = (state ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(s)) return s;
  return "NA";
}

function canAccessReport(args: {
  actor: Doc<"appUsers">;
  actorTherapistId: Id<"therapists"> | null;
  report: Doc<"mandatoryReports">;
}) {
  if (args.actor.deletedAt) return false;
  if (!isStaff(args.actor.role as AppRole)) return false;
  if (
    args.actorTherapistId &&
    args.actorTherapistId === args.report.therapistId
  )
    return true;
  if (args.actor.role === "supervisor") return true;
  if (isLegalAdmin(args.actor)) return true;
  return false;
}

export const initiate = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    reportType: v.union(
      v.literal("child_abuse"),
      v.literal("elder_abuse"),
      v.literal("duty_to_warn"),
    ),
    // optional link to a specific session
    sessionId: v.optional(v.id("sessions")),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt)
      throw new ConvexError("Unauthorized");
    if (resolved.role === "patient") throw new ConvexError("Forbidden");
    if (!resolved.therapistId)
      throw new ConvexError("Therapist profile not found.");

    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");

    // State-specific templates depend on decrypted state, which is PHI-adjacent in our model.
    // Store a best-effort normalized value; UI can refine based on decrypted state for the viewing clinician.
    const state = normalizeState(undefined);

    // Snapshot: last few transcript snippets (if any) and note references.
    const snippets: string[] = [];
    const sessionId = args.sessionId ?? null;
    if (sessionId) {
      const t = await ctx.db
        .query("transcriptSegments")
        .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
        .order("desc")
        .take(20);
      for (const seg of t.slice(0, 5)) {
        const text = (seg.editedText ?? seg.text ?? "").trim();
        if (text) snippets.push(text.slice(0, 240));
      }
    }

    const noteRefs: string[] = [];
    const notes = await ctx.db
      .query("notes")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(10);
    for (const n of notes.slice(0, 3)) {
      noteRefs.push(
        `note:${String(n._id)} status:${n.status} type:${n.noteType}`,
      );
    }

    const now = Date.now();
    const reportId = await ctx.db.insert("mandatoryReports", {
      patientId: args.patientId,
      therapistId: resolved.therapistId,
      initiatedByClerkUserId: args.actorClerkUserId,
      state,
      reportType: args.reportType,
      status: "initiated",
      legalHold: true,
      formJson: JSON.stringify({ basis: "" }),
      contextJson: JSON.stringify({
        sessionId,
        transcriptSnippets: snippets,
        priorNoteRefs: noteRefs,
      }),
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("mandatoryReportEvents", {
      reportId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "initiated",
      metadataJson: JSON.stringify({
        reportType: args.reportType,
        state,
      }).slice(0, 5000),
      createdAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "mandatory_report.initiated",
      resourceType: "mandatoryReport",
      resourceId: String(reportId),
      metadata: JSON.stringify({
        patientId: args.patientId,
        reportType: args.reportType,
        state,
      }).slice(0, 5000),
      createdAt: now,
    });

    return { reportId };
  },
});

export const listForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt) return [];
    if (!isStaff(resolved.role as AppRole)) return [];

    const rows = await ctx.db
      .query("mandatoryReports")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(50);

    return rows
      .filter((r) =>
        canAccessReport({
          actor: resolved.user!,
          actorTherapistId: resolved.therapistId,
          report: r,
        }),
      )
      .map((r) => ({
        reportId: r._id,
        reportType: r.reportType,
        status: r.status,
        state: r.state,
        legalHold: r.legalHold,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        sentAt: r.sentAt ?? null,
      }));
  },
});

export const getForActor = query({
  args: { actorClerkUserId: v.string(), reportId: v.id("mandatoryReports") },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt) return null;
    const report = await ctx.db.get(args.reportId);
    if (!report) return null;
    if (
      !canAccessReport({
        actor: resolved.user,
        actorTherapistId: resolved.therapistId,
        report,
      })
    )
      return null;

    return report;
  },
});

export const updateDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    reportId: v.id("mandatoryReports"),
    formJson: v.string(),
    recipientName: v.optional(v.string()),
    recipientFax: v.optional(v.string()),
    recipientPhone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt)
      throw new ConvexError("Unauthorized");
    const report = await ctx.db.get(args.reportId);
    if (!report) throw new ConvexError("Not found");
    if (
      !canAccessReport({
        actor: resolved.user,
        actorTherapistId: resolved.therapistId,
        report,
      })
    )
      throw new ConvexError("Forbidden");

    const now = Date.now();
    await ctx.db.patch(report._id, {
      status: "draft",
      formJson: args.formJson.slice(0, 80_000),
      recipientName: args.recipientName?.trim().slice(0, 200),
      recipientFax: args.recipientFax?.trim().slice(0, 80),
      recipientPhone: args.recipientPhone?.trim().slice(0, 80),
      updatedAt: now,
    });
    await ctx.db.insert("mandatoryReportEvents", {
      reportId: report._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "updated",
      createdAt: now,
    });
    return { ok: true };
  },
});

export const markSent = mutation({
  args: {
    actorClerkUserId: v.string(),
    reportId: v.id("mandatoryReports"),
    outcome: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt)
      throw new ConvexError("Unauthorized");
    const report = await ctx.db.get(args.reportId);
    if (!report) throw new ConvexError("Not found");
    if (
      !canAccessReport({
        actor: resolved.user,
        actorTherapistId: resolved.therapistId,
        report,
      })
    )
      throw new ConvexError("Forbidden");

    const now = Date.now();
    await ctx.db.patch(report._id, {
      status: "sent",
      outcome: args.outcome?.trim().slice(0, 1000),
      sentAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("mandatoryReportEvents", {
      reportId: report._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "sent",
      createdAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "mandatory_report.sent",
      resourceType: "mandatoryReport",
      resourceId: String(report._id),
      createdAt: now,
    });
    return { ok: true };
  },
});

export const attachPdf = mutation({
  args: {
    actorClerkUserId: v.string(),
    reportId: v.id("mandatoryReports"),
    pdfStorageId: v.id("_storage"),
    fileAssetId: v.id("fileAssets"),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt)
      throw new ConvexError("Unauthorized");
    const report = await ctx.db.get(args.reportId);
    if (!report) throw new ConvexError("Not found");
    if (
      !canAccessReport({
        actor: resolved.user,
        actorTherapistId: resolved.therapistId,
        report,
      })
    )
      throw new ConvexError("Forbidden");

    const now = Date.now();
    await ctx.db.patch(report._id, {
      pdfStorageId: args.pdfStorageId,
      fileAssetId: args.fileAssetId,
      updatedAt: now,
    });
    await ctx.db.insert("mandatoryReportEvents", {
      reportId: report._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "pdf_generated",
      createdAt: now,
    });
    return { ok: true };
  },
});

export const listInitiatedForAlerts = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.user || resolved.user.deletedAt) return [];
    const role = resolved.user.role as AppRole;
    if (role !== "supervisor" && role !== "admin") return [];
    if (role === "admin" && !isLegalAdmin(resolved.user)) return [];

    const limit = Math.max(1, Math.min(args.limit ?? 25, 100));
    const rows = await ctx.db
      .query("mandatoryReports")
      .withIndex("by_status", (q) => q.eq("status", "initiated"))
      .order("desc")
      .take(limit);

    return rows.map((r) => ({
      reportId: r._id,
      patientId: r.patientId,
      therapistId: r.therapistId,
      reportType: r.reportType,
      state: r.state,
      createdAt: r.createdAt,
    }));
  },
});
