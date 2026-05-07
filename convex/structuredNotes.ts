import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type Template = "soap" | "dap" | "birp";
type VisitType = "initial" | "individual" | "family" | "group";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  if (!isStaff(user.role as AppRole)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role: user.role as AppRole, therapistId: byClerk._id };

  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail) return { role: user.role as AppRole, therapistId: byEmail._id };
  }
  return { role: user.role as AppRole, therapistId: null };
}

function clampJson(value: unknown, maxLen: number) {
  const raw = JSON.stringify(value ?? {});
  return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
}

function defaultTemplateFromSettings(args: {
  visitType: VisitType;
  settings: {
    noteTemplateInitial?: Template;
    noteTemplateIndividual?: Template;
    noteTemplateFamily?: Template;
    noteTemplateGroup?: Template;
  } | null;
}): Template {
  const s = args.settings ?? {};
  if (args.visitType === "initial") return (s.noteTemplateInitial as Template) ?? "soap";
  if (args.visitType === "family") return (s.noteTemplateFamily as Template) ?? "soap";
  if (args.visitType === "group") return (s.noteTemplateGroup as Template) ?? "dap";
  return (s.noteTemplateIndividual as Template) ?? "soap";
}

export const getOrCreateForSession = mutation({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions"), noteType: v.optional(v.union(v.literal("progress"), v.literal("intake"))) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      if (!resolved?.therapistId || resolved.therapistId !== session.therapistId) throw new ConvexError("Not authorized.");
    }

    const existing = await ctx.db
      .query("notes")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .order("desc")
      .take(1);
    if (existing[0]) return existing[0]._id;

    const appt = await ctx.db.get(session.appointmentId);
    const visitType = (appt?.visitType ?? "individual") as VisitType;
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.actorClerkUserId))
      .unique();
    const template = defaultTemplateFromSettings({ visitType, settings });

    const now = Date.now();
    const noteId = await ctx.db.insert("notes", {
      sessionId: session._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      noteType: args.noteType ?? "progress",
      template,
      status: "draft",
      createdByClerkUserId: args.actorClerkUserId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      body: "",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.created",
      resourceType: "note",
      resourceId: String(noteId),
      createdAt: now,
    });

    // Seed version 1 empty.
    const v1 = await ctx.db.insert("noteVersions", {
      noteId,
      sessionId: session._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      template,
      fieldsJson: JSON.stringify({}),
      version: 1,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    await ctx.db.patch(noteId, { currentVersionId: v1, updatedAt: now });

    return noteId;
  },
});

export const getNote = query({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId) throw new ConvexError("Not authorized.");
    }

    const session = await ctx.db.get(note.sessionId);
    const patient = await ctx.db.get(note.patientId);

    const version = note.currentVersionId ? await ctx.db.get(note.currentVersionId) : null;
    const fields = version?.fieldsJson ? (JSON.parse(version.fieldsJson) as Record<string, string>) : {};

    return {
      noteId: note._id,
      sessionId: note.sessionId,
      appointmentId: session?.appointmentId ?? null,
      patientId: note.patientId,
      patientDisplayName: patient?.displayName ?? "Patient",
      therapistId: note.therapistId,
      template: (note.template ?? "soap") as Template,
      status: note.status,
      version: version?.version ?? 1,
      fields,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      signedAt: note.signedAt ?? null,
    };
  },
});

export const saveDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    fields: v.any(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId) throw new ConvexError("Not authorized.");
    }

    if (note.status === "signed_final") throw new ConvexError("Note is signed and final. Use amendment.");

    const now = Date.now();
    const current = note.currentVersionId ? await ctx.db.get(note.currentVersionId) : null;
    const nextVersion = (current?.version ?? 0) + 1;

    const fieldsJson = clampJson(args.fields, 60_000);
    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template: args.template,
      fieldsJson,
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });

    await ctx.db.patch(note._id, {
      template: args.template,
      currentVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      status: note.status === "awaiting_supervisor_review" ? "draft" : note.status,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.draft_saved",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({ version: nextVersion, template: args.template }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const requestSupervisorReview = mutation({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");
    if (actor.role !== "therapist") throw new ConvexError("Only therapists can request review.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
    if (!resolved?.therapistId || resolved.therapistId !== note.therapistId) throw new ConvexError("Not authorized.");
    if (note.status !== "draft") throw new ConvexError("Note must be draft.");

    const now = Date.now();
    await ctx.db.patch(note._id, { status: "awaiting_supervisor_review", updatedAt: now });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.review_requested",
      resourceType: "note",
      resourceId: String(note._id),
      createdAt: now,
    });
  },
});

export const signFinal = mutation({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    // Therapist can sign their own; supervisors/admins can sign too (policy can tighten later).
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId) throw new ConvexError("Not authorized.");
    }

    if (!note.currentVersionId) throw new ConvexError("No note content.");

    const now = Date.now();
    await ctx.db.patch(note._id, {
      status: "signed_final",
      signedAt: now,
      signedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.db.patch(note.currentVersionId, { signedAt: now, signedByClerkUserId: args.actorClerkUserId });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.signed_final",
      resourceType: "note",
      resourceId: String(note._id),
      createdAt: now,
    });
  },
});

export const amendSigned = mutation({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes"), reason: v.string(), fields: v.any() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    if (note.status !== "signed_final") throw new ConvexError("Only signed notes can be amended.");
    if (!note.currentVersionId) throw new ConvexError("Missing current version.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId) throw new ConvexError("Not authorized.");
    }

    const current = await ctx.db.get(note.currentVersionId);
    if (!current) throw new ConvexError("Missing current version.");

    const now = Date.now();
    const nextVersion = current.version + 1;
    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template: current.template,
      fieldsJson: clampJson(args.fields, 60_000),
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      amendedFromVersionId: current._id,
      amendmentReason: args.reason.trim().slice(0, 500),
    });

    await ctx.db.patch(note._id, {
      status: "draft",
      currentVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.amendment_started",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({ amendedFromVersion: current.version, newVersion: nextVersion }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const listUnsignedForTherapist = query({
  args: { actorClerkUserId: v.string(), therapistId: v.optional(v.id("therapists")) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole)) return [];

    let therapistId = args.therapistId ?? null;
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(ctx, args.actorClerkUserId);
      therapistId = resolved?.therapistId ?? null;
    }
    if (!therapistId) return [];

    // Can't express != on an index scan; fetch recent and filter in memory.
    const recent = await ctx.db
      .query("notes")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .order("desc")
      .take(200);
    const rows = recent.filter((n) => n.status !== "signed_final" && n.status !== "void");

    const now = Date.now();
    const out: Array<{ noteId: Id<"notes">; patientId: Id<"patients">; sessionId: Id<"sessions">; status: string; ageHours: number }> = [];
    for (const n of rows) {
      const ageHours = (now - n.updatedAt) / 3600000;
      out.push({ noteId: n._id, patientId: n.patientId, sessionId: n.sessionId, status: n.status, ageHours });
    }
    out.sort((a, b) => b.ageHours - a.ageHours);
    return out.slice(0, 50);
  },
});

export const agingReport = query({
  args: { actorClerkUserId: v.string(), lookbackDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor") throw new ConvexError("Not authorized.");

    const days = Math.min(365, Math.max(1, Math.floor(args.lookbackDays ?? 14)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("notes")
      .filter((q) => q.gte(q.field("updatedAt"), since))
      .filter((q) => q.neq(q.field("status"), "signed_final"))
      .take(500);

    const now = Date.now();
    const buckets = { gt24: 0, gt48: 0, gt72: 0 };
    for (const n of rows) {
      const age = (now - n.updatedAt) / 3600000;
      if (age > 24) buckets.gt24 += 1;
      if (age > 48) buckets.gt48 += 1;
      if (age > 72) buckets.gt72 += 1;
    }
    return { lookbackDays: days, totalUnsigned: rows.length, buckets };
  },
});
